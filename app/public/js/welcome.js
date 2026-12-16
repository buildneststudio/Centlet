'use strict';
// Only mount this on public and onboarding screens. The tour contains
// illustrative amounts, never records or credentials from an account.
(()=>{
  const c=window.CentletCloud;
  c.mountWelcome=root=>{
    root.innerHTML=`<main class="gate gate-welcome">
      <svg class="swell" aria-hidden="true" viewBox="0 0 1440 300" preserveAspectRatio="none">
      <defs>
       <linearGradient id="wave-ice" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".42"/><stop offset=".09" stop-color="#e2f1ff" stop-opacity=".19"/><stop offset="1" stop-color="#5d9cfa" stop-opacity=".08"/></linearGradient>
       <linearGradient id="wave-edge"><stop stop-color="#fff" stop-opacity=".9"/><stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset=".65" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".97"/></linearGradient>
      </defs>
      <path d="M-150 77 C110 46 190 336 580 320 S980 342 1140 245 S1390 109 1590 106 V450 H-150Z"/>
      <path d="M-150 216 C96 73 370 358 640 326 S977 385 1197 252 Q1420 147 1590 193 V461 H-150Z"/>
      </svg>
      <section class="tour" aria-label="Centlet features" aria-roledescription="carousel">
         <div class="brand">${c.logo}</div>
         <div class="artwork" role="group" tabindex="0" aria-label="Product tour. Swipe or use the left and right arrow keys to change scenes.">
          <div id="welcome-stage" data-scene="0" aria-hidden="true">
           <div class="floor"></div>
           <div class="pose date"><div class="object"><img decoding="async" class="sprite calendar" alt="" draggable="false" width="1254" height="1254" src="/assets/centlet-calendar.webp">
             <div class="date-mark">${c.icon("check","ico")}</div>
           </div></div>
           <div class="pose purse"><div class="object">
              <img decoding="async" class="sprite wallet" alt="" draggable="false" width="1254" height="1254" src="/assets/centlet-wallet.webp">
              <div class="slot"><div class="paper"><img decoding="async" class="sprite receipt" alt="" draggable="false" width="1254" height="1254" src="/assets/centlet-receipt.webp"></div></div>
           </div></div>
           <div class="pose ring"><div class="object"><img decoding="async" class="sprite donut" alt="" draggable="false" width="1254" height="1254" src="/assets/centlet-donut.webp"></div></div>
           <div class="tickets">
             <div class="chip paper-card"><i>${c.icon("cart","ico")}</i><b>Groceries</b><span>SAR 125</span></div>
             <div class="chip paper-card"><i>${c.icon("coffee","ico")}</i><b>Coffee</b><span>SAR 18</span></div>
             <div class="chip paper-card"><i>${c.icon("car","ico")}</i><b>Taxi</b><span>SAR 42</span></div>
           </div>
           <div class="balance paper-card">
             <div><i>${c.icon("target","ico")}</i><b>Monthly budget</b></div>
             <div class="cash"><strong>3,000</strong><span>of 5,000 SAR</span></div>
             <div class="track"><div></div></div>
             <div class="left">SAR 2,000 left</div>
           </div>
           <div class="notice paper-card">
             <div class="nrow"><i>${c.icon("cloud","ico")}</i><div><b>Cloud storage</b><small>Due tomorrow</small></div></div>
             <div class="nrow due"><span>Monthly</span><b>SAR 25</b></div>
           </div>
           <div class="chime paper-card">${c.icon("bell","ico")}<span></span></div>
          </div>
         </div>
         <div class="words">
          <p>Track expenses, set budgets and stay on top of bills.</p>
          <p hidden>See where your money goes, receipt by receipt.</p>
          <p hidden>Check how much of your monthly budget is left.</p>
          <p hidden>Get reminders before subscriptions and debts are due.</p>
         </div>
         <div class="controls" role="group" aria-label="Tour controls">
          <button type="button" data-slide="0" aria-current="true" aria-label="Overview"><i><span></span></i></button>
          <button type="button" data-slide="1" aria-label="Expenses"><i><span></span></i></button>
          <button type="button" data-slide="2" aria-label="Budget"><i><span></span></i></button>
          <button type="button" data-slide="3" aria-label="Reminders"><i><span></span></i></button>
          <button type="button" id="tour-play" aria-label="Pause tour" title="Pause tour"><svg viewBox="0 0 18 18" class="ico"><path id="tour-glyph" d="M6 4v10m6-10v10"/></svg></button>
         </div>
       </section>
      <div class="gate-side">
        <section class="panel gate-panel">
          <div class="gate-tabs" role="group" aria-label="Account access">
            <button type="button" data-go="login">Sign in</button>
            <button type="button" data-go="signup">${c.icon('lock')}Sign up</button>
          </div>
          <div class="gate-step"></div>
        </section>
        ${c.licenseNotice}
      </div>
    </main>`;
    const $=s=>root.querySelector(s), $$=s=>Array.from(root.querySelectorAll(s));
    const shell=$('.gate-welcome'), panel=$('.gate-panel'), step=$('.gate-step'), tabs=$('.gate-tabs');
    const stage=$('#welcome-stage'), deck=$('.artwork'), play=$('#tour-play');
    const slides=$$('[data-slide]'), captions=$$('.words p');
    const mq=matchMedia('(prefers-reduced-motion: reduce)'), small=matchMedia('(max-width:900px)');
    const events=new AbortController(), {signal}=events;
    const ease='cubic-bezier(.22,.8,.19,1)', spring='cubic-bezier(.21,.8,.28,1.08)';
    let current=0, playing=!mq.matches, onForm=false, progress, transition, entrance;
    function animate(el,frames,ms,delay=0,easing=ease){
      if(mq.matches||!el?.animate)return;
      return el.animate(frames,{duration:ms,delay,easing,fill:'backwards'});
    }
    // Measure the three poses only on scene changes and animate the
    // transforms. Images rest at their actual CSS size for crisp edges.
    const pieces=$$('.pose');
    const travel=new WeakMap();
    function arrange(next,opening){
      const moving=!opening&&!mq.matches&&stage.offsetWidth;
      const from=moving?pieces.map(el=>el.getBoundingClientRect()):[];
      for(const el of pieces)travel.get(el)?.cancel();
      stage.dataset.scene=String(next);
      if(!moving)return;
      const to=pieces.map(el=>el.getBoundingClientRect());
      pieces.forEach((el,j)=>{
        const a=from[j],b=to[j],dx=(a.left-b.left)+(a.width-b.width)/2,dy=(a.top-b.top)+(a.height-b.height)/2;
        if(!b.width||!a.width||Math.abs(dx)+Math.abs(dy)+Math.abs(a.width-b.width)<.5)return;
        travel.set(el,animate(el,[{transform:'translate('+dx+'px,'+dy+'px) scale('+(a.width/b.width)+')'},{transform:'none'}],870,0,'cubic-bezier(.28,.86,.21,1.045)'));
      });
    }
    function tell(i,dir=1,opening=false){
      current=(i+slides.length)%slides.length;
      progress?.cancel();
      progress=undefined;
      arrange(current,opening);
      slides.forEach((s,j)=>{
        if(j===current)s.setAttribute('aria-current','true');
        else s.removeAttribute('aria-current');
        s.classList.toggle('past',j<current);
      });
      captions.forEach((p,j)=>{
        for(const old of p.getAnimations())old.cancel();
        const show=j===current;
        if(show){
          p.hidden=false;
          animate(p,[{opacity:0,transform:'translateX('+dir*14+'px)'},{opacity:1,transform:'translateX(0)'}],410,opening?90:155);
        }else if(!p.hidden){
          const a=animate(p,[{opacity:1,transform:'translateX(0)'},{opacity:0,transform:'translateX('+(-dir*13)+'px)'}],165);
          if(a)a.onfinish=()=>{if(j!==current)p.hidden=true};
          else p.hidden=true;
        }
      });
      deck.setAttribute('aria-label',captions[current].textContent+' Scene '+(current+1)+' of '+slides.length+'. Swipe or use arrow keys to change scene.');
      for(const el of $$('.paper,.object,.donut,.calendar'))for(const a of el.getAnimations())if(!a.animationName)a.cancel();
      if(opening){
        const pop=(sel,y,angle,delay)=>animate($(sel),[
          {opacity:0,transform:'translate3d(0,'+y+'em,0) rotate('+angle+'deg) scale(.8)'},
          {opacity:1,offset:.6,transform:'translate3d(0,-5em,0) rotate(-1deg) scale(1.01)'},
          {opacity:1,transform:'none'}],760,delay,spring);
        pop('.purse .object',19,-6,45); pop('.calendar',30,14,140);
        animate($('.donut'),[{opacity:0,transform:'translate3d(66em,6em,0) rotate(64deg)'},{opacity:1,offset:.7,transform:'translate3d(-3em,0,0) rotate(-3deg)'},{transform:'none'}],850,180,spring);
      }
      if(current===0||current===1){
        animate($('.paper'),[
          {transform:'translateY('+(opening?63:30)+'em) rotate(-7deg)'},
          {transform:'translateY(-8em) rotate(-10deg)',offset:.62},
          {transform:'translateY(0) rotate(-7deg)'}],880,opening?180:260,spring);
      }
      if(current===2)animate($('.donut'),[{transform:'rotate(72deg)'},{transform:'rotate(-3deg)',offset:.74},{transform:'none'}],1110,120,spring);
      if(current===3)animate($('.calendar'),[{transform:'rotate(9deg)'},{transform:'rotate(-1.6deg)',offset:.69},{transform:'none'}],1020,100,spring);
    }

    // One compositor animation is both the timer and progress bar.
    // Stop its clock during input, in background tabs and on mobile setup.
    function sync(){
      if(signal.aborted||!shell.isConnected)return;
      const paused=!playing||onForm||document.hidden||(small.matches&&shell.classList.contains('is-setup'));
      shell.classList.toggle('paused',paused);
      const label=playing?'Pause tour':'Play tour';
      play.title=label;
      play.setAttribute('aria-label',label);
      $('#tour-glyph').setAttribute('d',playing?'M6 4v10m6-10v10':'M5.5 3.5 14 9l-8.5 5.5Z');
      $('#tour-glyph').setAttribute('fill',playing?'none':'currentColor');
      if(!stage.classList.contains('ready'))return;
      if(paused){progress?.pause();return;}
      if(!progress){
        progress=slides[current].querySelector('span').animate(
          [{transform:'scaleX(0)'},{transform:'scaleX(1)'}],{duration:6400,fill:'forwards'});
        progress.onfinish=()=>{
          if(!signal.aborted&&shell.isConnected&&playing&&!onForm&&!document.hidden)go(current+1,1);
        };
      }else progress.play();
    }
    function go(n,dir){
      onForm=false;
      tell(n,dir);
      sync();
    }
    play.onclick=()=>{onForm=false;playing=!playing;sync();};
    slides.forEach((el,i)=>{el.onclick=()=>go(i,i<current?-1:1);});
    document.addEventListener('visibilitychange',sync,{signal});
    mq.addEventListener('change',()=>{playing=!mq.matches;sync();},{signal});
    small.addEventListener('change',sync,{signal});
    $('.tour').onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
      e.preventDefault();
      const dir=e.key==='ArrowLeft'?-1:1;
      go(current+dir,dir);
      if(e.target.matches('[data-slide]'))slides[current].focus({preventScroll:true});
    };
    let startX=null;
    deck.onpointerdown=e=>{startX=e.clientX;deck.setPointerCapture(e.pointerId);};
    deck.onpointercancel=()=>{startX=null;};
    deck.onpointerup=e=>{
      if(startX==null)return;
      const dx=e.clientX-startX;
      startX=null;
      if(Math.abs(dx)>32){const dir=dx>0?-1:1;go(current+dir,dir);}
    };
    panel.addEventListener('focusin',e=>{
      onForm=e.target.matches('input,select,.select-trigger');
      sync();
    });
    panel.addEventListener('focusout',()=>{onForm=false;sync();});
    panel.addEventListener('change',e=>{
      if(e.target.name!=='currency')return;
      for(const el of $$('.chip span,.cash span,.left,.due b')){
        el.textContent=el.textContent.replace(/[A-Z]{3}/,e.target.value);
      }
    });
    Promise.all($$('.sprite').map(img=>img.decode())).then(()=>{
      if(signal.aborted||!shell.isConnected)return;
      stage.classList.add('ready');
      if(current===0)tell(0,1,true);
      sync();
    }).catch(()=>{
      // A failed illustration must never prevent account access.
      if(!signal.aborted)shell.classList.add('no-art');
    });

    return {
      update(html,mode,allowSignups){
        const setup=mode==='setup';
        const first=!step.firstElementChild;
        const before=panel.getBoundingClientRect().height;
        transition?.cancel();
        entrance?.cancel();
        shell.classList.toggle('is-setup',setup);
        tabs.hidden=mode!=='login'&&mode!=='signup';
        const signup=tabs.querySelector('[data-go=signup]');
        signup.setAttribute('aria-disabled',String(!allowSignups));
        if(!allowSignups&&mode==='login')signup.setAttribute('aria-describedby','signup-closed');
        else signup.removeAttribute('aria-describedby');
        for(const btn of tabs.children)btn.setAttribute('aria-pressed',String(btn.dataset.go===mode));
        step.innerHTML=html;
        onForm=false;
        panel.inert=false;
        const after=panel.getBoundingClientRect().height;
        if(!first&&!setup&&before!==after){
          transition=animate(panel,[{height:before+'px',overflow:'clip'},{height:after+'px',overflow:'clip'}],395);
        }
        const offset=first?0:mode==='login'?-14:14;
        entrance=animate(step,[{opacity:0,transform:'translate3d('+offset+'px,6px,0)'},{opacity:1,transform:'none'}],360,first?0:65);
        sync();
      },
      destroy(){
        events.abort();
        progress?.cancel();
        transition?.cancel();
        entrance?.cancel();
        shell.remove();
      }
    };
  };
})();
