import {WorkerEntrypoint} from 'cloudflare:workers';
import app,{documentAi} from './index.mjs';

export default app;
// Only reachable through a service binding from another Daso worker, never over HTTP.
export class DocumentAi extends WorkerEntrypoint {
  settings(){return documentAi(this.env).settings();}
  save(input){return documentAi(this.env).save(input);}
  models(input){return documentAi(this.env).models(input);}
  read(request){return documentAi(this.env).read(request);}
}
