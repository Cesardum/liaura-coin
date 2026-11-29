#ifndef MONERO_CRYPTO_H
#define MONERO_CRYPTO_H

#include "crypto/crypto.h"
extern "C" {
#include "crypto/crypto-ops.h"
}

static inline int monero_crypto_ge25519_scalarmult(unsigned char *r, const unsigned char *s, const unsigned char *p) {
  ge_p3 A;
  ge_p2 R;
  if (ge_frombytes_vartime(&A, p) != 0) return -1;
  ge_scalarmult(&R, s, &A);
  ge_tobytes(r, &R);
  return 0;
}

static inline int monero_crypto_generate_key_derivation(unsigned char *d, const unsigned char *p, const unsigned char *s) {
  return crypto::generate_key_derivation(
    *reinterpret_cast<const crypto::public_key*>(p),
    *reinterpret_cast<const crypto::secret_key*>(s),
    *reinterpret_cast<crypto::key_derivation*>(d)
  ) ? 0 : -1;
}

static inline int monero_crypto_generate_subaddress_public_key(unsigned char *out, const unsigned char *p, const unsigned char *s) {
  ge_p3 A;
  ge_p2 R;
  if (ge_frombytes_vartime(&A, p) != 0) return -1;
  ge_scalarmult(&R, s, &A);
  ge_tobytes(out, &R);
  return 0;
}

#endif
