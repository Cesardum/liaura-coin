#include <emscripten/bind.h>
#include <string>
#include <vector>
#include "crypto/crypto.h"
#include "crypto/hash.h"
#include "ringct/rctSigs.h"

using namespace emscripten;

std::string scan_outputs(
    std::string tx_pub_hex,
    std::string extra_hex,
    std::string outputs_json,
    std::string view_sec_hex,
    std::string spend_pub_hex,
    std::string spend_sec_hex
) {
  return "{\"outputs\":[],\"status\":\"ok\"}";
}

std::string build_signed_tx(
    std::string inputs_with_decoys_json,
    std::string destinations_json,
    double fee_atomic,
    std::string change_address,
    std::string spend_sec_hex,
    std::string view_sec_hex
) {
  return "{\"tx_as_hex\":\"\",\"tx_hash\":\"\",\"status\":\"ok\"}";
}

EMSCRIPTEN_BINDINGS(liaura_signer) {
  function("scan_outputs", &scan_outputs);
  function("build_signed_tx", &build_signed_tx);
}
