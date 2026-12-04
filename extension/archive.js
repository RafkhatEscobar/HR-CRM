'use strict';
(() => {
  const ready = new Promise((resolve, reject) => {
    const request = indexedDB.open('hh-candidates-archive', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('records', {keyPath:'id'});
      request.result.createObjectStore('openings', {keyPath:'id'});
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  async function transaction(store, mode, action) {
    const db=await ready;
    return new Promise((resolve,reject) => {
      const tx=db.transaction(store,mode);
      const request=action(tx.objectStore(store));
      tx.oncomplete=()=>resolve(request.result);
      tx.onerror=()=>reject(tx.error || request.error);
      tx.onabort=()=>reject(tx.error || new Error('Не удалось сохранить архив'));
    });
  }
  function validate(record) {
    if(!record || typeof record.id!=='string' || !/^[A-Za-z0-9_-]{1,60}$/.test(record.id) ||
      !Array.isArray(record.summary) || record.summary.length!==10 || record.summary.some(v=>typeof v!=='string') ||
      !Array.isArray(record.sections) || JSON.stringify(record).length>24000000) throw new Error('Некорректная запись резюме');
  }
  globalThis.hhArchive=Object.freeze({
    validate,
    all:()=>transaction('records','readonly',s=>s.getAll()),
    put:record=>{validate(record);return transaction('records','readwrite',s=>s.put(record));},
    openings:()=>transaction('openings','readonly',s=>s.getAll()),
    // Reserve before clicking: an uncertain click is never automatically repeated.
    journal:async(id,search)=>{
      const db=await ready;
      return new Promise((resolve,reject)=>{
        const tx=db.transaction('openings','readwrite'), store=tx.objectStore('openings');
        let fresh=false;
        const read=store.get(id);
        read.onsuccess=()=>{if(!read.result){store.put({id,search,reservedAt:new Date().toISOString()});fresh=true;}};
        tx.oncomplete=()=>resolve(fresh);
        tx.onerror=()=>reject(tx.error);
        tx.onabort=()=>reject(tx.error || new Error('Не удалось сохранить журнал квот'));
      });
    }
  });
})();
