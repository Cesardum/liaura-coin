#include <algorithm>
#include <array>
#include <map>
#include <utility>
#include <cerrno>
#include <cctype>
#include <cmath>
#include <emscripten/bind.h>
#include <string>
#include <vector>
#include <cstring>
#include <cstdio>
#include "crypto/crypto.h"
#include "crypto/hash.h"
#include "ringct/rctSigs.h"
#include "cryptonote_basic/cryptonote_basic.h"
#include "cryptonote_basic/cryptonote_format_utils.h"
#include "device/device_default.hpp"

using namespace emscripten;

static bool hex_to_bytes(const std::string& hex, uint8_t* out, size_t len) {
  if (hex.size() != len * 2) return false;
  const auto nibble = [](unsigned char c) -> int {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
  };
  for (size_t i = 0; i < len; ++i) {
    const int hi = nibble(hex[2 * i]), lo = nibble(hex[2 * i + 1]);
    if (hi < 0 || lo < 0) return false;
    out[i] = static_cast<uint8_t>((hi << 4) | lo);
  }
  return true;
}

static std::string bytes_to_hex(const uint8_t* in, size_t len) {
  static const char* H = "0123456789abcdef";
  std::string out(len * 2, '0');
  for (size_t i = 0; i < len; ++i) {
    out[i * 2] = H[(in[i] >> 4) & 0xf];
    out[i * 2 + 1] = H[in[i] & 0xf];
  }
  return out;
}

std::string scan_outputs(
    std::string tx_pub_hex,
    std::string out_pub_hex,
    uint32_t output_index,
    std::string view_sec_hex,
    std::string spend_pub_hex,
    std::string spend_sec_hex
) {
  crypto::public_key tx_pub{}, out_pub{}, spend_pub{}, derived_pub{};
  crypto::secret_key view_sec{}, spend_sec{}, out_sec{};
  crypto::key_derivation derivation{};
  crypto::key_image ki{};

  if (!hex_to_bytes(tx_pub_hex, reinterpret_cast<uint8_t*>(&tx_pub), 32) ||
      !hex_to_bytes(out_pub_hex, reinterpret_cast<uint8_t*>(&out_pub), 32) ||
      !hex_to_bytes(view_sec_hex, reinterpret_cast<uint8_t*>(&view_sec), 32) ||
      !hex_to_bytes(spend_pub_hex, reinterpret_cast<uint8_t*>(&spend_pub), 32)) {
    return "{\"ok\":false,\"error\":\"invalid_hex\"}";
  }

  if (!crypto::generate_key_derivation(tx_pub, view_sec, derivation)) {
    return "{\"ok\":false,\"error\":\"derivation_failed\"}";
  }
  if (!crypto::derive_public_key(derivation, output_index, spend_pub, derived_pub)) {
    return "{\"ok\":false,\"error\":\"derive_pub_failed\"}";
  }

  bool mine = (std::memcmp(&derived_pub, &out_pub, 32) == 0);
  std::string ki_hex = "";
  if (mine && hex_to_bytes(spend_sec_hex, reinterpret_cast<uint8_t*>(&spend_sec), 32)) {
    crypto::derive_secret_key(derivation, output_index, spend_sec, out_sec);
    crypto::generate_key_image(out_pub, out_sec, ki);
    ki_hex = bytes_to_hex(reinterpret_cast<const uint8_t*>(&ki), 32);
  }

  return std::string("{\"ok\":true,\"mine\":") + (mine ? "true" : "false") +
         ",\"key_image\":\"" + ki_hex + "\"}";
}

// Matches the native wallet's SubAddr domain and little-endian account/child indices.
constexpr uint32_t max_subaddress_index = 50;
struct SubaddressLookahead {
  std::array<crypto::public_key, max_subaddress_index + 1> ordered{};
  std::map<std::string, uint32_t> by_spend;
};

static std::string pub_hex(const crypto::public_key& key) {
  return bytes_to_hex(reinterpret_cast<const uint8_t*>(&key), 32);
}

static bool parse_secret(const std::string& hex, crypto::secret_key& sec) {
  auto* bytes = reinterpret_cast<unsigned char*>(&sec);
  return hex_to_bytes(hex, bytes, 32) && sc_check(bytes) == 0 && sc_isnonzero(bytes);
}

static const SubaddressLookahead& subaddress_lookahead(
    const crypto::secret_key& view, const crypto::public_key& spend) {
  // Single-wallet module-local cache, indexed by a fingerprint rather than a retained secret.
  static SubaddressLookahead cache;
  static crypto::hash cache_id{};
  static bool initialized = false;
  uint8_t material[64]{};
  std::memcpy(material, &view, 32);
  std::memcpy(material + 32, &spend, 32);
  crypto::hash id{};
  crypto::cn_fast_hash(material, sizeof(material), id);
  memwipe(material, sizeof(material));
  if (initialized && std::memcmp(&id, &cache_id, sizeof(id)) == 0) return cache;

  hw::core::device_default hwdev;
  SubaddressLookahead next;
  next.ordered[0] = spend;
  next.by_spend.emplace(pub_hex(spend), 0);
  for (uint32_t i = 1; i <= max_subaddress_index; ++i) {
    const crypto::secret_key m = hwdev.get_subaddress_secret_key(view, {0, i});
    next.ordered[i] = rct::rct2pk(rct::addKeys(rct::pk2rct(spend), rct::scalarmultBase(rct::sk2rct(m))));
    next.by_spend.emplace(pub_hex(next.ordered[i]), i);
  }
  cache = std::move(next);
  cache_id = id;
  initialized = true;
  return cache;
}

static crypto::secret_key subaddress_spend_secret(
    const crypto::secret_key& view, const crypto::secret_key& spend, uint32_t index) {
  if (index == 0) return spend;
  hw::core::device_default hwdev;
  const crypto::secret_key m = hwdev.get_subaddress_secret_key(view, {0, index});
  crypto::secret_key result{};
  hwdev.sc_secret_add(result, spend, m);
  return result;
}

std::string make_subaddresses(std::string view_sec_hex, std::string spend_pub_hex) {
  crypto::secret_key view{};
  crypto::public_key spend{};
  if (!parse_secret(view_sec_hex, view) ||
      !hex_to_bytes(spend_pub_hex, reinterpret_cast<uint8_t*>(&spend), 32) ||
      !crypto::check_key(spend)) return R"({"ok":false,"error":"invalid_account_keys"})";
  const auto& lookahead = subaddress_lookahead(view, spend);
  std::string result = R"({"ok":true,"addresses":[)";
  for (uint32_t i = 0; i <= max_subaddress_index; ++i) {
    const auto& d = lookahead.ordered[i];
    crypto::public_key c{};
    if (i == 0) {
      if (!crypto::secret_key_to_public_key(view, c)) return R"({"ok":false,"error":"invalid_view_key"})";
    } else {
      c = rct::rct2pk(rct::scalarmultKey(rct::pk2rct(d), rct::sk2rct(view)));
    }
    if (i) result += ',';
    result += R"({"index":)" + std::to_string(i) + R"(,"publicSpendKey":")" + pub_hex(d) +
              R"(","publicViewKey":")" + pub_hex(c) + R"("})";
  }
  return result + "]}";
}

std::string scan_output_v127(
    std::string tx_pub_hex, std::string out_pub_hex, uint32_t output_index,
    std::string view_sec_hex, std::string spend_pub_hex, std::string spend_sec_hex,
    std::string ecdh_amount_hex, std::string additional_tx_pub_hex) {
  crypto::public_key out_pub{}, spend_pub{}, candidate{};
  crypto::secret_key view_sec{}, spend_sec{}, out_sec{};
  if (!hex_to_bytes(out_pub_hex, reinterpret_cast<uint8_t*>(&out_pub), 32) ||
      !parse_secret(view_sec_hex, view_sec) ||
      !hex_to_bytes(spend_pub_hex, reinterpret_cast<uint8_t*>(&spend_pub), 32) ||
      !crypto::check_key(spend_pub)) return R"({"ok":false,"error":"invalid_account_or_output_key"})";

  const auto& lookahead = subaddress_lookahead(view_sec, spend_pub);
  crypto::key_derivation derivation{};
  bool derivation_valid = false;
  for (const auto* tx_hex : {&tx_pub_hex, &additional_tx_pub_hex}) {
    if (tx_hex->empty() || (tx_hex == &additional_tx_pub_hex && *tx_hex == tx_pub_hex)) continue;
    crypto::public_key tx_pub{};
    if (!hex_to_bytes(*tx_hex, reinterpret_cast<uint8_t*>(&tx_pub), 32) ||
        !crypto::generate_key_derivation(tx_pub, view_sec, derivation)) continue;
    derivation_valid = true;
    if (!crypto::derive_subaddress_public_key(out_pub, derivation, output_index, candidate)) continue;
    const auto match = lookahead.by_spend.find(pub_hex(candidate));
    if (match == lookahead.by_spend.end()) continue;
    const uint32_t minor = match->second;

    std::string ki_hex;
    if (!spend_sec_hex.empty()) {
      if (!parse_secret(spend_sec_hex, spend_sec)) return R"({"ok":false,"error":"invalid_spend_secret"})";
      const crypto::secret_key sub_spend = subaddress_spend_secret(view_sec, spend_sec, minor);
      crypto::derive_secret_key(derivation, output_index, sub_spend, out_sec);
      crypto::public_key verified{};
      if (!crypto::secret_key_to_public_key(out_sec, verified) || std::memcmp(&verified, &out_pub, 32) != 0)
        return R"({"ok":false,"error":"inconsistent_spend_secret"})";
      crypto::key_image ki{};
      crypto::generate_key_image(out_pub, out_sec, ki);
      ki_hex = bytes_to_hex(reinterpret_cast<const uint8_t*>(&ki), 32);
    }

    uint8_t encoded[8]{};
    bool amount_ok = ecdh_amount_hex.size() >= 16 &&
                     hex_to_bytes(ecdh_amount_hex.substr(0, 16), encoded, sizeof(encoded));
    uint64_t amount = 0;
    if (amount_ok) {
      crypto::ec_scalar scalar{};
      crypto::derivation_to_scalar(derivation, output_index, scalar);
      uint8_t buf[38]{};
      std::memcpy(buf, "amount", 6);
      std::memcpy(buf + 6, scalar.data, 32);
      crypto::hash h{};
      crypto::cn_fast_hash(buf, sizeof(buf), h);
      for (size_t i = 0; i < sizeof(encoded); ++i)
        amount |= static_cast<uint64_t>(encoded[i] ^ static_cast<uint8_t>(h.data[i])) << (8 * i);
    }
    return R"({"ok":true,"mine":true,"subaddress_index":)" + std::to_string(minor) +
           R"(,"tx_pub_hex":")" + pub_hex(tx_pub) + R"(","key_image":")" + ki_hex +
           R"(","amount_ok":)" + (amount_ok ? "true" : "false") +
           R"(,"decrypted_amount":")" + std::to_string(amount) + R"("})";
  }
  if (!derivation_valid) return R"({"ok":false,"error":"derivation_failed"})";
  return R"({"ok":true,"mine":false,"key_image":"","amount_ok":false,"decrypted_amount":"0"})";
}

std::string scan_outputs_rct(
    std::string tx_pub_hex, std::string out_pub_hex, uint32_t output_index,
    std::string view_sec_hex, std::string spend_pub_hex, std::string spend_sec_hex,
    std::string ecdh_amount_hex) {
  return scan_output_v127(tx_pub_hex, out_pub_hex, output_index, view_sec_hex,
                          spend_pub_hex, spend_sec_hex, ecdh_amount_hex, "");
}

// Constrói e assina uma cryptonote::transaction v2 com rct::genRctSimple (CLSAG + Bulletproofs)
static std::string build_signed_tx_impl(
    std::string source_tx_pub_hex,
    uint32_t real_out_idx,
    std::string sender_view_sec_hex,
    std::string sender_spend_sec_hex,
    uint64_t real_global_index,
    uint64_t in_amount,
    std::string sender_view_pub_hex,
    std::string sender_spend_pub_hex,
    std::string dest_view_pub_hex,
    std::string dest_spend_pub_hex,
    uint64_t out_amount,
    uint64_t fee_atomic,
    std::string decoys_csv,
    int is_coinbase,
    uint32_t source_subaddress_index,
    bool dest_is_subaddress
) {
  crypto::public_key source_tx_pub{}, in_pub{}, dest_pub{};
  crypto::secret_key sender_view_sec{}, sender_spend_sec{}, in_sec{}, in_scalar{};
  crypto::key_derivation in_deriv{};
  crypto::public_key sender_view_pub{}, sender_spend_pub{}, dest_view_pub{};
  if (!hex_to_bytes(source_tx_pub_hex, reinterpret_cast<uint8_t*>(&source_tx_pub), 32) ||
      !parse_secret(sender_view_sec_hex, sender_view_sec) ||
      !parse_secret(sender_spend_sec_hex, sender_spend_sec) ||
      !hex_to_bytes(sender_view_pub_hex, reinterpret_cast<uint8_t*>(&sender_view_pub), 32) ||
      !hex_to_bytes(sender_spend_pub_hex, reinterpret_cast<uint8_t*>(&sender_spend_pub), 32) ||
      !hex_to_bytes(dest_view_pub_hex, reinterpret_cast<uint8_t*>(&dest_view_pub), 32) ||
      !hex_to_bytes(dest_spend_pub_hex, reinterpret_cast<uint8_t*>(&dest_pub), 32)) {
    return "{\"ok\":false,\"error\":\"invalid_hex\"}";
  }

  if (source_subaddress_index > max_subaddress_index) return R"({"ok":false,"error":"subaddress_index_out_of_range"})";
  if (!out_amount || out_amount > in_amount || fee_atomic > in_amount - out_amount)
    return R"({"ok":false,"error":"invalid_amount_or_fee"})";
  crypto::public_key expected_view{}, expected_spend{};
  if (!crypto::secret_key_to_public_key(sender_view_sec, expected_view) ||
      !crypto::secret_key_to_public_key(sender_spend_sec, expected_spend) ||
      std::memcmp(&expected_view, &sender_view_pub, 32) != 0 ||
      std::memcmp(&expected_spend, &sender_spend_pub, 32) != 0)
    return R"({"ok":false,"error":"inconsistent_sender_keys"})";
  if (!crypto::check_key(dest_pub) || !crypto::check_key(dest_view_pub))
    return R"({"ok":false,"error":"invalid_destination_key"})";

  cryptonote::transaction tx;
  tx.version = 2;
  tx.unlock_time = 0;
  crypto::secret_key tx_sec = rct::rct2sk(rct::skGen());
  crypto::public_key tx_pub{};
  // One external destination, while own change is excluded from native destination classification.
  // Standard: R = rG. Subaddress (C,D): R = rD so aR = rC for the recipient.
  if (dest_is_subaddress) tx_pub = rct::rct2pk(rct::scalarmultKey(rct::pk2rct(dest_pub), rct::sk2rct(tx_sec)));
  else if (!crypto::secret_key_to_public_key(tx_sec, tx_pub))
    return R"({"ok":false,"error":"tx_public_key_failed"})";
  cryptonote::add_tx_pub_key_to_extra(tx, tx_pub);

  const auto& lookahead = subaddress_lookahead(sender_view_sec, sender_spend_pub);
  const crypto::secret_key input_spend = subaddress_spend_secret(sender_view_sec, sender_spend_sec, source_subaddress_index);
  if (!crypto::generate_key_derivation(source_tx_pub, sender_view_sec, in_deriv) ||
      !crypto::derive_public_key(in_deriv, real_out_idx, lookahead.ordered[source_subaddress_index], in_pub))
    return R"({"ok":false,"error":"input_derivation_failed"})";
  crypto::derivation_to_scalar(in_deriv, real_out_idx, in_scalar);
  crypto::derive_secret_key(in_deriv, real_out_idx, input_spend, in_sec);
  crypto::key_image ki{};
  crypto::generate_key_image(in_pub, in_sec, ki);
  struct RingMember { uint64_t idx; rct::ctkey pk; bool is_real; };
  std::vector<RingMember> ring;
  rct::ctkey real_pk{};
  real_pk.dest = rct::pk2rct(in_pub);
  rct::key real_input_mask = is_coinbase ? rct::identity() : rct::genCommitmentMask(rct::sk2rct(in_scalar));
  real_pk.mask = rct::commit(in_amount, real_input_mask);
  ring.push_back({real_global_index, real_pk, true});

  size_t pos = 0;
  while (pos < decoys_csv.size()) {
    size_t semi = decoys_csv.find(';', pos);
    std::string item = (semi == std::string::npos) ? decoys_csv.substr(pos) : decoys_csv.substr(pos, semi - pos);
    pos = (semi == std::string::npos) ? decoys_csv.size() : semi + 1;
    if (item.empty()) continue;
    size_t c1 = item.find(':');
    size_t c2 = (c1 == std::string::npos) ? std::string::npos : item.find(':', c1 + 1);
    if (c1 == std::string::npos || c2 == std::string::npos) return "{\"ok\":false,\"error\":\"invalid_decoy_format\"}";
    std::string idx_str = item.substr(0, c1);
    if (idx_str.empty() || !std::all_of(idx_str.begin(), idx_str.end(), [](unsigned char ch){ return std::isdigit(ch); })) {
      return "{\"ok\":false,\"error\":\"non_numeric_decoy_index\"}";
    }
    errno = 0;
    char* endptr = nullptr;
    uint64_t gidx = std::strtoull(idx_str.c_str(), &endptr, 10);
    if (errno == ERANGE || endptr != idx_str.c_str() + idx_str.size()) {
      return "{\"ok\":false,\"error\":\"decoy_index_overflow\"}";
    }
    for (const auto& rm : ring) {
      if (rm.idx == gidx) return "{\"ok\":false,\"error\":\"duplicate_global_index\"}";
    }
    std::string pk_h = item.substr(c1 + 1, c2 - c1 - 1);
    std::string mk_h = item.substr(c2 + 1);
    rct::ctkey dpk{};
    if (!hex_to_bytes(pk_h, dpk.dest.bytes, 32) || !hex_to_bytes(mk_h, dpk.mask.bytes, 32)) {
      return "{\"ok\":false,\"error\":\"invalid_decoy_hex\"}";
    }
    ring.push_back({gidx, dpk, false});
  }
  if (ring.size() != 16) {
    return std::string("{\"ok\":false,\"error\":\"ring_size_must_be_16_got_") + std::to_string(ring.size()) + "\"}";
  }
  std::sort(ring.begin(), ring.end(), [](const RingMember& a, const RingMember& b) { return a.idx < b.idx; });

  unsigned int real_output_idx = 0;
  cryptonote::txin_to_key txin{};
  txin.amount = 0;
  txin.k_image = ki;
  uint64_t prev_idx = 0;
  for (size_t i = 0; i < ring.size(); ++i) {
    if (ring[i].is_real) real_output_idx = static_cast<unsigned int>(i);
    txin.key_offsets.push_back(i == 0 ? ring[i].idx : (ring[i].idx - prev_idx));
    prev_idx = ring[i].idx;
  }
  tx.vin.push_back(txin);

  crypto::key_derivation d0{};
  crypto::public_key out_pk_0{};
  if (!crypto::generate_key_derivation(dest_view_pub, tx_sec, d0) ||
      !crypto::derive_public_key(d0, 0, dest_pub, out_pk_0))
    return "{\"ok\":false,\"error\":\"destination_derivation_failed\"}";

  cryptonote::txout_to_tagged_key txout0{};
  txout0.key = out_pk_0;
  crypto::derive_view_tag(d0, 0, txout0.view_tag);
  cryptonote::tx_out vout0{};
  vout0.amount = 0;
  vout0.target = txout0;
  tx.vout.push_back(vout0);

  const uint64_t change_amount = in_amount - out_amount - fee_atomic;
  rct::keyV destinations{rct::pk2rct(out_pk_0)};
  std::vector<uint64_t> amounts{out_amount};

  crypto::public_key out_pk_1{};
  crypto::key_derivation d1{};
  if (change_amount > 0) {
    if (!crypto::generate_key_derivation(tx_pub, sender_view_sec, d1) ||
        !crypto::derive_public_key(d1, 1, sender_spend_pub, out_pk_1))
      return "{\"ok\":false,\"error\":\"change_derivation_failed\"}";
    cryptonote::txout_to_tagged_key txout1{};
    txout1.key = out_pk_1;
    crypto::derive_view_tag(d1, 1, txout1.view_tag);
    cryptonote::tx_out vout1{};
    vout1.amount = 0;
    vout1.target = txout1;
    tx.vout.push_back(vout1);
    destinations.push_back(rct::pk2rct(out_pk_1));
    amounts.push_back(change_amount);
  }

  std::string pblob = cryptonote::t_serializable_object_to_blob(static_cast<const cryptonote::transaction_prefix&>(tx));
  crypto::hash tx_prefix_hash{};
  crypto::cn_fast_hash(pblob.data(), pblob.size(), tx_prefix_hash);

  rct::ctkey in_sk{};
  in_sk.dest = rct::sk2rct(in_sec);
  in_sk.mask = real_input_mask;
  rct::ctkeyV inSk{in_sk};

  rct::ctkeyM mixRing(1);
  for (const auto& m : ring) mixRing[0].push_back(m.pk);

  rct::keyV amount_keys;
  crypto::secret_key ak0{};
  crypto::derivation_to_scalar(d0, 0, ak0);
  amount_keys.push_back(rct::sk2rct(ak0));
  if (change_amount > 0) {
    crypto::secret_key ak1{};
    crypto::derivation_to_scalar(d1, 1, ak1);
    amount_keys.push_back(rct::sk2rct(ak1));
  }
  rct::ctkeyV outSk;
  rct::RCTConfig rct_config{rct::RangeProofPaddedBulletproof, 4};
  hw::core::device_default hwdev;

  try {
  tx.rct_signatures = rct::genRctSimple(
      rct::hash2rct(tx_prefix_hash),
      inSk,
      destinations,
      std::vector<uint64_t>{in_amount},
      amounts,
      fee_atomic,
      mixRing,
      amount_keys,
      std::vector<unsigned int>{real_output_idx},
      outSk,
      rct_config,
      hwdev
  );

  } catch (const std::exception&) {
    return "{\"ok\":false,\"error\":\"ringct_signing_failed\"}";
  }
  std::string blob = cryptonote::t_serializable_object_to_blob(tx);
  crypto::hash tx_hash = cryptonote::get_transaction_hash(tx);
  bool rct_ok = !tx.rct_signatures.p.CLSAGs.empty() || !tx.rct_signatures.p.MGs.empty();
  size_t clsag_s = tx.rct_signatures.p.CLSAGs.empty() ? 0 : tx.rct_signatures.p.CLSAGs[0].s.size();
  return std::string("{\"ok\":") + (rct_ok ? "true" : "false") + ",\"ring_size\":" + std::to_string(txin.key_offsets.size()) + ",\"clsag_s\":" + std::to_string(clsag_s) + ",\"extra_len\":" + std::to_string(tx.extra.size()) + ",\"tx_as_hex\":\"" +
         bytes_to_hex(reinterpret_cast<const uint8_t*>(blob.data()), blob.size()) +
         "\",\"tx_hash\":\"" +
         bytes_to_hex(reinterpret_cast<const uint8_t*>(&tx_hash), 32) + "\"}";
}

// Use JavaScript Number at the Embind boundary, but never accept a rounded
// amount or index. Internally the native transaction math is strictly uint64_t.
static bool exact_uint64(double n) {
  return std::isfinite(n) && n >= 0 && n <= 9007199254740991.0 && std::floor(n) == n;
}

std::string build_signed_tx_v127(
    std::string source_tx_pub_hex, uint32_t real_out_idx, std::string sender_view_sec_hex,
    std::string sender_spend_sec_hex, double real_global_index, double in_amount,
    std::string sender_view_pub_hex, std::string sender_spend_pub_hex, std::string dest_view_pub_hex,
    std::string dest_spend_pub_hex, double out_amount, double fee_atomic, std::string decoys_csv,
    int is_coinbase, uint32_t source_subaddress_index, bool dest_is_subaddress) {
  if (!exact_uint64(real_global_index) || !exact_uint64(in_amount) ||
      !exact_uint64(out_amount) || !exact_uint64(fee_atomic))
    return R"({"ok":false,"error":"integer_outside_js_safe_range"})";
  return build_signed_tx_impl(source_tx_pub_hex, real_out_idx, sender_view_sec_hex,
      sender_spend_sec_hex, static_cast<uint64_t>(real_global_index), static_cast<uint64_t>(in_amount),
      sender_view_pub_hex, sender_spend_pub_hex, dest_view_pub_hex, dest_spend_pub_hex,
      static_cast<uint64_t>(out_amount), static_cast<uint64_t>(fee_atomic), decoys_csv,
      is_coinbase, source_subaddress_index, dest_is_subaddress);
}

std::string build_signed_tx(
    std::string source_tx_pub_hex, uint32_t real_out_idx, std::string sender_view_sec_hex,
    std::string sender_spend_sec_hex, double real_global_index, double in_amount,
    std::string sender_view_pub_hex, std::string sender_spend_pub_hex, std::string dest_view_pub_hex,
    std::string dest_spend_pub_hex, double out_amount, double fee_atomic, std::string decoys_csv,
    int is_coinbase) {
  return build_signed_tx_v127(source_tx_pub_hex, real_out_idx, sender_view_sec_hex,
      sender_spend_sec_hex, real_global_index, in_amount, sender_view_pub_hex, sender_spend_pub_hex,
      dest_view_pub_hex, dest_spend_pub_hex, out_amount, fee_atomic, decoys_csv, is_coinbase, 0, false);
}

EMSCRIPTEN_BINDINGS(liaura_signer) {
  function("scan_outputs", &scan_outputs);
  function("scan_outputs_rct", &scan_outputs_rct);
  function("build_signed_tx", &build_signed_tx);
  function("make_subaddresses", &make_subaddresses);
  function("scan_output_v127", &scan_output_v127);
  function("build_signed_tx_v127", &build_signed_tx_v127);
}

namespace epee {
  void mlocker::lock(void*, size_t) {}
  void mlocker::unlock(void*, size_t) {}
}

#include "easylogging++.h"
INITIALIZE_EASYLOGGINGPP

extern "C" int crypto_verify_32(const unsigned char *x, const unsigned char *y) {
  unsigned int d = 0;
  for (int i = 0; i < 32; ++i) d |= (x[i] ^ y[i]);
  return (1 & ((d - 1) >> 8)) - 1;
}

extern "C" void sc_reduce32copy(unsigned char *sc, const unsigned char *in) {
  std::memcpy(sc, in, 32);
  sc_reduce32(sc);
}


namespace cryptonote {
  void get_transaction_prefix_hash(const transaction_prefix& tx, crypto::hash& h) {
    std::string blob = t_serializable_object_to_blob(tx);
    crypto::cn_fast_hash(blob.data(), blob.size(), h);
  }
}
