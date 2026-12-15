import assert from 'node:assert/strict';

export async function checkNoRevenue({call,state}){
 let data=await state();
 const project=data.projects.find(p=>p.id===data.reports[0].projectId),person=project.employees[0],position=data.positions[0],before=data.reports.length;
 const report={id:'',projectId:project.id,date:'2026-12-08',endDate:'2026-12-08',team:person.code,employeeMembers:[{employeeId:person.id,name:person.firstName+' '+person.lastName,code:person.code,trial:false}],author:'Erfasser',area:'',lines:[],state:'draft',noRevenue:true,note:''};
 await call('saveReport',{report:{...report,note:'Transport',lines:[{positionId:position.id,quantity:1,remark:''}]}},400);
 const id=(await call('saveReport',{report})).id;
 await call('finalizeReport',{id},400);
 await call('saveReport',{report:{...report,id,updatedAt:(await state()).reports.find(r=>r.id===id).updatedAt,note:'Transport zur Baustelle'}});
 await call('finalizeReport',{id});
 data=await state();const saved=data.reports.find(r=>r.id===id);
 assert.equal(saved.noRevenue,true);assert.equal(saved.state,'ready');assert.equal(saved.lines.length,0);assert.equal(saved.note,'Transport zur Baustelle');
 await call('deleteReport',{id,reason:'Testbericht'});
 assert.equal((await state()).reports.length,before);
 console.log('PASS: 0 € Umsatz Aufmaß needs a note, takes no positions and finishes without lines.');
}
