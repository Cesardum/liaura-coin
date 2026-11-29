#include <algorithm>
#include <cerrno>
#include <cctype>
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
  for (size_t i = 0; i < len; ++i) {
    unsigned int v = 0;
    if (std::sscanf(hex.c_str() + i * 2, "%2x", &v) != 1) return false;
    out[i] = static_cast<uint8_t>(v);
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

std::string scan_outputs_rct(
    std::string tx_pub_hex,
    std::string out_pub_hex,
    uint32_t output_index,
    std::string view_sec_hex,
    std::string spend_pub_hex,
    std::string spend_sec_hex,
    std::string ecdh_amount_hex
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
  std::string decrypted_amount_str = "0";
  bool amount_ok = false;

  if (mine) {
    if (hex_to_bytes(spend_sec_hex, reinterpret_cast<uint8_t*>(&spend_sec), 32)) {
      crypto::derive_secret_key(derivation, output_index, spend_sec, out_sec);
      crypto::generate_key_image(out_pub, out_sec, ki);
      ki_hex = bytes_to_hex(reinterpret_cast<const uint8_t*>(&ki), 32);
    }

    if (ecdh_amount_hex.size() >= 16) {
      uint8_t ecdh_bytes[8]{};
      if (hex_to_bytes(ecdh_amount_hex.substr(0, 16), ecdh_bytes, 8)) {
        crypto::ec_scalar scalar{};
        crypto::derivation_to_scalar(derivation, output_index, scalar);
        uint8_t buf[38]{};
        std::memcpy(buf, "amount", 6);
        std::memcpy(buf + 6, scalar.data, 32);
        crypto::hash h{};
        crypto::cn_fast_hash(buf, sizeof(buf), h);
        uint64_t mask = 0;
        uint64_t enc = 0;
        for (int i = 0; i < 8; ++i) {
          mask |= (static_cast<uint64_t>(static_cast<uint8_t>(h.data[i])) << (8 * i));
          enc |= (static_cast<uint64_t>(ecdh_bytes[i]) << (8 * i));
        }
        uint64_t amount = enc ^ mask;
        decrypted_amount_str = std::to_string(amount);
        amount_ok = true;
      }
    }
  }

  return std::string("{\"ok\":true,\"mine\":") + (mine ? "true" : "false") +
         ",\"key_image\":\"" + ki_hex + "\"" +
         ",\"amount_ok\":" + (amount_ok ? "true" : "false") +
         ",\"decrypted_amount\":\"" + decrypted_amount_str + "\"}";
}

// Constrói e assina uma cryptonote::transaction v2 com rct::genRctSimple (CLSAG + Bulletproofs)
std::string build_signed_tx(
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
    int is_coinbase
) {
  crypto::public_key source_tx_pub{}, in_pub{}, dest_pub{};
  crypto::secret_key sender_view_sec{}, sender_spend_sec{}, in_sec{}, in_scalar{};
  crypto::key_derivation in_deriv{};
  crypto::public_key sender_view_pub{}, sender_spend_pub{}, dest_view_pub{};
  if (!hex_to_bytes(source_tx_pub_hex, reinterpret_cast<uint8_t*>(&source_tx_pub), 32) ||
      !hex_to_bytes(sender_view_sec_hex, reinterpret_cast<uint8_t*>(&sender_view_sec), 32) ||
      !hex_to_bytes(sender_spend_sec_hex, reinterpret_cast<uint8_t*>(&sender_spend_sec), 32) ||
      !hex_to_bytes(sender_view_pub_hex, reinterpret_cast<uint8_t*>(&sender_view_pub), 32) ||
      !hex_to_bytes(sender_spend_pub_hex, reinterpret_cast<uint8_t*>(&sender_spend_pub), 32) ||
      !hex_to_bytes(dest_view_pub_hex, reinterpret_cast<uint8_t*>(&dest_view_pub), 32) ||
      !hex_to_bytes(dest_spend_pub_hex, reinterpret_cast<uint8_t*>(&dest_pub), 32)) {
    return "{\"ok\":false,\"error\":\"invalid_hex\"}";
  }

  cryptonote::transaction tx;
  tx.version = 2;
  tx.unlock_time = 0;
  crypto::secret_key tx_sec = rct::rct2sk(rct::skGen());
  crypto::public_key tx_pub{};
  crypto::secret_key_to_public_key(tx_sec, tx_pub);
  cryptonote::add_tx_pub_key_to_extra(tx, tx_pub);

  crypto::generate_key_derivation(source_tx_pub, sender_view_sec, in_deriv);
  crypto::derivation_to_scalar(in_deriv, real_out_idx, in_scalar);
  crypto::derive_public_key(in_deriv, real_out_idx, sender_spend_pub, in_pub);
  crypto::derive_secret_key(in_deriv, real_out_idx, sender_spend_sec, in_sec);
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
  crypto::generate_key_derivation(dest_view_pub, tx_sec, d0);
  crypto::derive_public_key(d0, 0, dest_pub, out_pk_0);

  cryptonote::txout_to_tagged_key txout0{};
  txout0.key = out_pk_0;
  crypto::derive_view_tag(d0, 0, txout0.view_tag);
  cryptonote::tx_out vout0{};
  vout0.amount = 0;
  vout0.target = txout0;
  tx.vout.push_back(vout0);

  uint64_t change_amount = (in_amount > out_amount + fee_atomic) ? (in_amount - out_amount - fee_atomic) : 0;
  rct::keyV destinations{rct::pk2rct(out_pk_0)};
  std::vector<uint64_t> amounts{out_amount};

  crypto::public_key out_pk_1{};
  if (change_amount > 0) {
    crypto::key_derivation d1{};
    crypto::generate_key_derivation(sender_view_pub, tx_sec, d1);
    crypto::derive_public_key(d1, 1, sender_spend_pub, out_pk_1);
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
    crypto::key_derivation d1_ak{};
    crypto::generate_key_derivation(sender_view_pub, tx_sec, d1_ak);
    crypto::secret_key ak1{};
    crypto::derivation_to_scalar(d1_ak, 1, ak1);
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

  std::string blob = cryptonote::tx_to_blob(tx);
  crypto::hash tx_hash = cryptonote::get_transaction_hash(tx);
  } catch (const std::exception& e) {
    return std::string("{\"ok\":false,\"error\":\"") + e.what() + "\"}";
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

EMSCRIPTEN_BINDINGS(liaura_signer) {
  function("scan_outputs", &scan_outputs);
  function("scan_outputs_rct", &scan_outputs_rct);
  function("build_signed_tx", &build_signed_tx);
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
