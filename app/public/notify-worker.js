self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const url=new URL('/',self.location.origin);
    url.hash='reminders';
    const list=await clients.matchAll({type:'window',includeUncontrolled:true});
    const active=list.find(c=>new URL(c.url).origin===url.origin && ['/', '/index.html'].includes(new URL(c.url).pathname));
    if(!active) return clients.openWindow(url.href);
    active.postMessage('open-reminders');
    return active.focus();
  })());
});
