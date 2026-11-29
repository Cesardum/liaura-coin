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

// Constrói e assina uma cryptonote::transaction v2 com rct::genRctSimple (CLSAG + Bulletproofs)
std::string build_signed_tx(
    std::string in_ephemeral_sec_hex,
    std::string in_pub_hex,
    uint64_t in_amount,
    std::string dest_pub_spend_hex,
    uint64_t out_amount,
    uint64_t fee_atomic,
    std::string decoys_csv
) {
  crypto::secret_key in_sec{};
  crypto::public_key in_pub{}, dest_pub{};
  if (!hex_to_bytes(in_ephemeral_sec_hex, reinterpret_cast<uint8_t*>(&in_sec), 32) ||
      !hex_to_bytes(in_pub_hex, reinterpret_cast<uint8_t*>(&in_pub), 32) ||
      !hex_to_bytes(dest_pub_spend_hex, reinterpret_cast<uint8_t*>(&dest_pub), 32)) {
    return "{\"ok\":false,\"error\":\"invalid_hex\"}";
  }

  cryptonote::transaction tx;
  tx.version = 2;
  tx.unlock_time = 0;
  crypto::secret_key tx_sec = rct::rct2sk(rct::skGen());
  crypto::public_key tx_pub{};
  crypto::secret_key_to_public_key(tx_sec, tx_pub);
  cryptonote::add_tx_pub_key_to_extra(tx, tx_pub);

  crypto::key_image ki{};
  crypto::generate_key_image(in_pub, in_sec, ki);
  cryptonote::txin_to_key txin{};
  txin.amount = 0;
  txin.k_image = ki;
  txin.key_offsets.push_back(1);
  tx.vin.push_back(txin);

  cryptonote::txout_to_key txout{};
  txout.key = dest_pub;
  cryptonote::tx_out vout{};
  vout.amount = 0;
  vout.target = txout;
  tx.vout.push_back(vout);

  std::string pblob = cryptonote::t_serializable_object_to_blob(static_cast<const cryptonote::transaction_prefix&>(tx));
  crypto::hash tx_prefix_hash{};
  crypto::cn_fast_hash(pblob.data(), pblob.size(), tx_prefix_hash);

  rct::keyV destinations;
  destinations.push_back(rct::pk2rct(dest_pub));
  std::vector<uint64_t> amounts{out_amount};

  rct::ctkey in_sk{};
  in_sk.dest = rct::sk2rct(in_sec);
  in_sk.mask = rct::identity();
  rct::ctkeyV inSk{in_sk};

  rct::ctkey in_pk{};
  in_pk.dest = rct::pk2rct(in_pub);
  in_pk.mask = rct::commit(in_amount, rct::identity());
  rct::ctkeyM mixRing(1);
  mixRing[0].push_back(in_pk);

  rct::keyV amount_keys{rct::skGen()};
  rct::ctkeyV outSk;
  rct::RCTConfig rct_config{rct::RangeProofPaddedBulletproof, 3};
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
      std::vector<unsigned int>{0},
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
  return std::string("{\"ok\":") + (rct_ok ? "true" : "false") + ",\"extra_len\":" + std::to_string(tx.extra.size()) + ",\"tx_as_hex\":\"" +
         bytes_to_hex(reinterpret_cast<const uint8_t*>(blob.data()), blob.size()) +
         "\",\"tx_hash\":\"" +
         bytes_to_hex(reinterpret_cast<const uint8_t*>(&tx_hash), 32) + "\"}";
}

EMSCRIPTEN_BINDINGS(liaura_signer) {
  function("scan_outputs", &scan_outputs);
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
