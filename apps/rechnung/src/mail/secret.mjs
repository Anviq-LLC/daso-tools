// Passwords and API keys are stored AES-GCM encrypted. The key is ENCRYPTION_KEY when set, otherwise one generated on first use and kept in the file bucket, apart from the database.
const encoder=new TextEncoder();
const toB64=bytes=>btoa(String.fromCharCode(...bytes));
const fromB64=text=>Uint8Array.from(atob(text),ch=>ch.charCodeAt(0));
const KEY_FILE='secrets/mail-key';
async function secretText(env,create) {
  if (env.ENCRYPTION_KEY&&env.ENCRYPTION_KEY.length>=16) return env.ENCRYPTION_KEY;
  const stored=await env.BUCKET.get(KEY_FILE);
  if (stored) return stored.text();
  if (!create) return '';
  const fresh=toB64(crypto.getRandomValues(new Uint8Array(32)));
  await env.BUCKET.put(KEY_FILE,fresh,{onlyIf:{etagDoesNotMatch:'*'}});
  return (await env.BUCKET.get(KEY_FILE)).text();
}
const keyFor=async(env,create)=>{
  const secret=await secretText(env,create);
  if (!secret) throw new Error('missing key');
  return crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',encoder.encode(secret)),'AES-GCM',false,['encrypt','decrypt']);
};
export async function seal(env,value) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},await keyFor(env,true),encoder.encode(value));
  return 'v1.'+toB64(iv)+'.'+toB64(new Uint8Array(data));
}
export async function open(env,sealed) {
  const [version,iv,data]=String(sealed||'').split('.');
  if (version!=='v1'||!iv||!data) return '';
  try {return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:fromB64(iv)},await keyFor(env,false),fromB64(data)));}
  catch {throw Object.assign(new Error('decrypt'),{userMessage:'Das gespeicherte Passwort lässt sich nicht entschlüsseln. Bitte neu eingeben.'});}
}
