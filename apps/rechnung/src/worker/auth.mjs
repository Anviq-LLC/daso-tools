import {isOfficeRole} from '../../../portal/src/roles.js';
import {readOnly} from '../../../lohn/src/worker/auth.ts';

// Identity comes only from a Cloudflare Access JWT that is verified here.
const b64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const json=s=>JSON.parse(new TextDecoder().decode(b64(s)));
let cached;

async function keys(env) {
  if(env.CF_ACCESS_JWKS) return JSON.parse(env.CF_ACCESS_JWKS).keys;
  const url='https://'+env.CF_ACCESS_TEAM_DOMAIN+'/cdn-cgi/access/certs';
  if(cached?.url===url && Date.now()-cached.at<3_600_000) return cached.keys;
  const response=await fetch(url);
  if(!response.ok) return [];
  cached={url,keys:(await response.json()).keys,at:Date.now()};
  return cached.keys;
}

export async function accessEmail(request,env) {
  // Local development only: never set DEV_IDENTITY in production.
  if(env.DEV_IDENTITY==='1' && !env.CF_ACCESS_AUD) return env.DEV_EMAIL || 'daso@dasoluft.com';
  const token=request.headers.get('cf-access-jwt-assertion');
  if(!token || !env.CF_ACCESS_TEAM_DOMAIN || !env.CF_ACCESS_AUD) return '';
  const [h,p,signature]=token.split('.');
  if(!signature) return '';
  try {
    const head=json(h), body=json(p), jwk=(await keys(env)).find(k=>k.kid===head.kid);
    if(head.alg!=='RS256' || !jwk) return '';
    const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
    if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,b64(signature),new TextEncoder().encode(h+'.'+p))) return '';
    if(![body.aud].flat().includes(env.CF_ACCESS_AUD) || body.iss!=='https://'+env.CF_ACCESS_TEAM_DOMAIN) return '';
    if(!(body.exp*1000>Date.now()) || typeof body.email!=='string') return '';
    return body.email.trim().toLowerCase();
  } catch {
    return '';
  }
}

// Buchhaltung, Büro and Geschäftsführung, as maintained in the Einteilung and the Mitarbeiter tool.
export async function allowed(env,email) {
  if(String(env.RECHNUNG_ALLOWED_EMAILS??'').toLowerCase().split(',').map(s=>s.trim()).includes(email)) return true;
  const accounting=await readOnly(env.PLAN).prepare("SELECT 1 AS ok FROM users WHERE lower(email)=? AND access_role='buchhaltung'").bind(email).first();
  if(accounting) return true;
  const employee=await readOnly(env.MA_DB).prepare('SELECT role FROM employees WHERE lower(email)=? AND archived_at IS NULL').bind(email).first();
  return isOfficeRole(employee?.role);
}
