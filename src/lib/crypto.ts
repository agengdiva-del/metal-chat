import type { DecryptedMessageContent } from '../types/metalchat';

const KEY_STORAGE_PREFIX = 'metalchat_e2ee_keypair_v1_';

export interface LocalKeyPairInfo {
  privateKey: CryptoKey;
  publicKeyX: string;
  publicKeyY: string;
  fingerprint: string;
}

interface StoredKeyJwk {
  privateJwk: JsonWebKey;
  publicJwk: JsonWebKey;
  fingerprint: string;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeKeyFingerprint(x: string, y: string): Promise<string> {
  const hex = await sha256Hex(`ECDH-P256:${x}:${y}`);
  return hex.slice(0, 16).toUpperCase();
}

export async function getOrCreateUserKeyPair(uid: string): Promise<LocalKeyPairInfo> {
  const storageKey = `${KEY_STORAGE_PREFIX}${uid}`;
  const raw = localStorage.getItem(storageKey);

  if (raw) {
    try {
      const parsed = JSON.parse(raw) as StoredKeyJwk;
      if (parsed.privateJwk && parsed.publicJwk?.x && parsed.publicJwk?.y) {
        const privateKey = await crypto.subtle.importKey(
          'jwk',
          parsed.privateJwk,
          { name: 'ECDH', namedCurve: 'P-256' },
          true,
          ['deriveKey']
        );
        const fingerprint =
          parsed.fingerprint || (await computeKeyFingerprint(parsed.publicJwk.x, parsed.publicJwk.y));
        return {
          privateKey,
          publicKeyX: parsed.publicJwk.x,
          publicKeyY: parsed.publicJwk.y,
          fingerprint,
        };
      }
    } catch {
      // Regenerate below if corrupted
    }
  }

  return rotateUserKeyPair(uid);
}

export async function rotateUserKeyPair(uid: string): Promise<LocalKeyPairInfo> {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey']
  );

  const privateJwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);
  const publicJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const x = publicJwk.x ?? '';
  const y = publicJwk.y ?? '';
  const fingerprint = await computeKeyFingerprint(x, y);

  const stored: StoredKeyJwk = { privateJwk, publicJwk, fingerprint };
  localStorage.setItem(`${KEY_STORAGE_PREFIX}${uid}`, JSON.stringify(stored));

  return {
    privateKey: keyPair.privateKey,
    publicKeyX: x,
    publicKeyY: y,
    fingerprint,
  };
}

export function exportLocalKeyBackup(uid: string): string | null {
  return localStorage.getItem(`${KEY_STORAGE_PREFIX}${uid}`);
}

export async function importLocalKeyBackup(uid: string, json: string): Promise<LocalKeyPairInfo> {
  const parsed = JSON.parse(json) as StoredKeyJwk;
  if (!parsed?.privateJwk?.d || !parsed?.publicJwk?.x || !parsed?.publicJwk?.y) {
    throw new Error('Format cadangan kunci E2EE tidak valid.');
  }
  const privateKey = await crypto.subtle.importKey(
    'jwk',
    parsed.privateJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey']
  );
  const fingerprint = await computeKeyFingerprint(parsed.publicJwk.x, parsed.publicJwk.y);
  const stored: StoredKeyJwk = {
    privateJwk: parsed.privateJwk,
    publicJwk: parsed.publicJwk,
    fingerprint,
  };
  localStorage.setItem(`${KEY_STORAGE_PREFIX}${uid}`, JSON.stringify(stored));
  return {
    privateKey,
    publicKeyX: parsed.publicJwk.x,
    publicKeyY: parsed.publicJwk.y,
    fingerprint,
  };
}

export async function deriveSharedAesKey(
  myPrivateKey: CryptoKey,
  peerX: string,
  peerY: string
): Promise<CryptoKey> {
  const peerPublicKey = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: peerX,
      y: peerY,
      ext: true,
    },
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  return crypto.subtle.deriveKey(
    { name: 'ECDH', public: peerPublicKey },
    myPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptPayload(
  aesKey: CryptoKey,
  payload: DecryptedMessageContent
): Promise<{ ciphertext: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    encoded
  );
  return {
    ciphertext: arrayBufferToBase64(encryptedBuffer),
    iv: arrayBufferToBase64(iv.buffer),
  };
}

export async function decryptPayload(
  aesKey: CryptoKey,
  ciphertextB64: string,
  ivB64: string
): Promise<DecryptedMessageContent> {
  try {
    const encryptedBuffer = base64ToArrayBuffer(ciphertextB64);
    const ivBuffer = new Uint8Array(base64ToArrayBuffer(ivB64));
    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBuffer },
      aesKey,
      encryptedBuffer
    );
    const json = new TextDecoder().decode(decryptedBuffer);
    const parsed = JSON.parse(json) as DecryptedMessageContent;
    return {
      text: parsed.text || '',
      audioBase64: parsed.audioBase64,
      mimeType: parsed.mimeType,
      decryptionError: false,
    };
  } catch {
    return {
      text: 'Pesan tidak dapat didekripsi dengan kunci perangkat saat ini.',
      decryptionError: true,
    };
  }
}

export async function computeSafetyNumber(
  myX: string,
  myY: string,
  peerX: string,
  peerY: string
): Promise<{ blocks: string[]; matrix: boolean[][] }> {
  const pair = [`${myX}:${myY}`, `${peerX}:${peerY}`].sort().join('|');
  const hex = await sha256Hex(`METALCHAT-SAFETY-V1:${pair}`);
  const hex2 = await sha256Hex(`METALCHAT-SAFETY-V2:${hex}`);
  const combined = hex + hex2; // 128 hex chars

  const blocks: string[] = [];
  for (let i = 0; i < 12; i++) {
    const slice = combined.slice(i * 6, i * 6 + 6);
    const num = parseInt(slice, 16) % 100000;
    blocks.push(num.toString().padStart(5, '0'));
  }

  // Symmetric 5x5 visual matrix for QR/fingerprint visual inspection
  const matrix: boolean[][] = [];
  for (let r = 0; r < 5; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < 5; c++) {
      const mirrorC = c > 2 ? 4 - c : c;
      const charIdx = (r * 3 + mirrorC) % hex.length;
      row.push(parseInt(hex[charIdx], 16) % 2 === 1);
    }
    matrix.push(row);
  }

  return { blocks, matrix };
}
