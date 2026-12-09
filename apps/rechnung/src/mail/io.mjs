const encoder=new TextEncoder(), decoder=new TextDecoder();
const failure=message=>Object.assign(new Error(message),{userMessage:message});

// Buffered line and byte reader over a socket. Works with Cloudflare sockets and any object with readable, writable and startTls.
export function socketIO(socket,timeoutMs=25000) {
  let reader,writer,buffer=new Uint8Array(65536),start=0,end=0,current=socket;
  const attach=()=>{reader=current.readable.getReader();writer=current.writable.getWriter();start=end=0;};
  attach();
  const fill=async()=>{
    const result=await Promise.race([reader.read(),new Promise((_,reject)=>setTimeout(()=>reject(failure('Zeitüberschreitung beim Mailserver.')),timeoutMs))]);
    if (result.done) throw failure('Der Mailserver hat die Verbindung beendet.');
    const chunk=result.value;
    if (end+chunk.length>buffer.length) {
      const next=new Uint8Array(Math.max(buffer.length*2,end-start+chunk.length));
      next.set(buffer.subarray(start,end));end-=start;start=0;buffer=next;
    }
    buffer.set(chunk,end);end+=chunk.length;
  };
  return {
    async line() {
      for (let from=start;;) {
        for (let i=from;i<end-1;i++) if (buffer[i]===13&&buffer[i+1]===10) {
          const text=decoder.decode(buffer.subarray(start,i));start=i+2;return text;
        }
        from=Math.max(start,end-1);
        await fill();
      }
    },
    async bytes(count) {
      while (end-start<count) await fill();
      const out=buffer.slice(start,start+count);start+=count;return out;
    },
    write:data=>writer.write(typeof data==='string'?encoder.encode(data):data),
    async startTls() {
      reader.releaseLock();writer.releaseLock();
      current=current.startTls();attach();
    },
    close() {try{current.close();}catch{}}
  };
}
