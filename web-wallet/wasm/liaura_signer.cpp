#include <emscripten/bind.h>
#include <string>
#include <vector>
#include <cstring>
#include <cstdio>
#include "crypto/crypto.h"
#include "crypto/hash.h"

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

EMSCRIPTEN_BINDINGS(liaura_signer) {
  function("scan_outputs", &scan_outputs);
}

namespace epee {
  void mlocker::lock(void*, size_t) {}
  void mlocker::unlock(void*, size_t) {}
}
