import {socketIO} from './io.mjs';

// cloudflare:sockets only exists inside the Worker runtime, so it is loaded on first use.
export async function openSocket({host,port,security}) {
  const {connect}=await import('cloudflare:sockets');
  return socketIO(connect({hostname:host,port},{secureTransport:security==='tls'?'on':'starttls',allowHalfOpen:false}));
}
