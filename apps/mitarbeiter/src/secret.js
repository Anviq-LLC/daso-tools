// Stored tokens are AES-GCM encrypted with the Worker secret ENCRYPTION_KEY. Without it nothing can be stored.
const enc = new TextEncoder();
const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const keyFor = async (env) => {
  if (!env.ENCRYPTION_KEY || env.ENCRYPTION_KEY.length < 16) throw new Error('ENCRYPTION_KEY ist nicht gesetzt.');
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode(env.ENCRYPTION_KEY)), 'AES-GCM', false, ['encrypt', 'decrypt']);
};
export async function seal(env, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return 'v1.' + b64(iv) + '.' + b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(env), enc.encode(value))));
}
export async function open(env, sealed) {
  const [version, iv, data] = String(sealed || '').split('.');
  if (version !== 'v1' || !iv || !data) return '';
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await keyFor(env), unb64(data)));
}
