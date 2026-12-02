import {actor} from '@/lib/auth';
import {readNuDirectory} from '@/lib/plan';
import {nuTeamChoices} from '@/lib/nu-team';
// Teams a project may add: exactly those the Nachunternehmer tool holds. Names and head counts only, no rates.
export async function GET(request:Request){try{
 await actor(request);
 const dir=await readNuDirectory();
 return Response.json({available:!!dir,firms:dir?nuTeamChoices(dir):[]},{headers:{'Cache-Control':'no-store'}});
}catch(e){return Response.json({error:e instanceof Error?e.message:'Nachunternehmer-Tool nicht erreichbar.'},{status:400});}}
