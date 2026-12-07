import {getDocument, GlobalWorkerOptions} from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc=workerUrl;

export function showPdf(container,data) {
  const assets=new URL('/pdf-preview/',location.origin).href;
  const task=getDocument({data,wasmUrl:assets+'wasm/',cMapUrl:assets+'cmaps/',
    standardFontDataUrl:assets+'standard_fonts/',iccUrl:assets+'iccs/',isEvalSupported:false});
  const pending=new Set();
  let observer, activeRender, closed=false, drawing=false;

  const showError=(element,message)=>{
    element.classList.add('pdf-error');
    element.textContent=message;
  };
  async function draw(doc) {
    if(drawing) return;
    drawing=true;
    try {
      while(pending.size&&!closed) {
        const element=pending.values().next().value;
        pending.delete(element);
        try {
          const page=await doc.getPage(Number(element.dataset.page));
          if(closed) return;
          const base=page.getViewport({scale:1});
          const resolution=Math.min(container.clientWidth*(devicePixelRatio||1),1800);
          const viewport=page.getViewport({scale:resolution/Math.max(base.width,base.height)});
          const canvas=document.createElement('canvas');
          canvas.width=Math.ceil(viewport.width);
          canvas.height=Math.ceil(viewport.height);
          activeRender=page.render({canvas,viewport});
          await activeRender.promise;
          if(!closed) element.replaceChildren(canvas);
          page.cleanup();
        } catch {
          if(!closed) showError(element,'Seite '+element.dataset.page+' konnte nicht angezeigt werden.');
        } finally {activeRender=null;}
      }
    } finally {drawing=false;}
  }
  task.promise.then(doc=>{
    if(closed) return;
    const pages=document.createDocumentFragment();
    observer=new IntersectionObserver(entries=>{
      for(const entry of entries) if(entry.isIntersecting){
        observer.unobserve(entry.target);
        pending.add(entry.target);
      }
      void draw(doc);
    },{root:container,rootMargin:'250px'});
    for(let number=1;number<=doc.numPages;number++){
      const element=document.createElement('div');
      element.className='pdf-page';
      element.dataset.page=number;
      element.setAttribute('role','img');
      element.setAttribute('aria-label','Seite '+number+' von '+doc.numPages);
      element.textContent='Seite '+number+' wird geladen …';
      pages.append(element);
      observer.observe(element);
    }
    container.replaceChildren(pages);
  }).catch(()=>{
    if(!closed) showError(container,'Die PDF konnte nicht angezeigt werden. Du kannst sie herunterladen oder in einem neuen Tab öffnen.');
  });
  return ()=>{
    closed=true;
    observer?.disconnect();
    activeRender?.cancel();
    void task.destroy().catch(()=>{});
  };
}
