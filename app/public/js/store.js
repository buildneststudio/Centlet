// In-memory ledger for the authenticated account. The server persists every change.
(() => {
  const id = () => (globalThis.crypto?.randomUUID?.() || `c-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const localDate = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const parseDate = value => {
    const [year, month, day] = value.split('-').map(Number);
    return new Date(year, month - 1, day);
  };
  const addDays = (value, days) => {
    const date = parseDate(value);
    date.setDate(date.getDate() + days);
    return localDate(date);
  };
  const addMonths = (value, count, anchorDay) => {
    const date = parseDate(value);
    const day = anchorDay || date.getDate();
    date.setDate(1);
    date.setMonth(date.getMonth() + count);
    date.setDate(Math.min(day, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()));
    return localDate(date);
  };
  const monthsPerCycle = frequency => ({ yearly: 12, quarterly: 3 })[frequency] || 1;
  const nonRecurring = frequency => frequency === 'once' || frequency === 'lifetime';
  // Older entries used the first line of Notes as the display name. An explicitly
  // empty title means use the category, even if the new entry has notes.
  function entryTitle(item,fallback){
    return item.title === undefined
      ? item.description?.split('\n',1)[0] || item.warranty?.name || fallback
      : item.title || fallback;
  }
  function nextDate(date, frequency, anchorDay, cycles = 1) {
    if (nonRecurring(frequency)) return '';
    return frequency === 'weekly' ? addDays(date, 7 * cycles) : addMonths(date, monthsPerCycle(frequency) * cycles, anchorDay);
  }
  const paidTotal = debt => debt.payments.reduce((sum,p) => sum+p.amount, debt.archivedPaid || 0);
  // Keep the first unpaid due date and balance as the schedule baseline.
  // Editing or removing a repayment then reverses its effect on the schedule.
  function updateSchedule(debt, reset = false) {
    if (!debt.installment || !debt.nextDue) { delete debt.schedule; return; }
    const paid = paidTotal(debt);
    if (reset || !debt.schedule) debt.schedule = { date: debt.nextDue, paid };
    const count = Math.floor((paid - debt.schedule.paid) / debt.installment);
    const anchor = debt.schedule.date;
    debt.nextDue = nextDate(anchor, debt.frequency, parseDate(anchor).getDate(), count);
  }
  function dueAmount(debt) {
    const paid = paidTotal(debt);
    const step = debt.installment;
    if (!step) return 0;
    const partial = ((paid - (debt.schedule?.paid ?? paid)) % step + step) % step;
    return Math.max(0, Math.min(step-partial, debt.original-paid));
  }
  // CSV payment imports must advance dates exactly as the editor does.
  if(typeof module!=='undefined'&&module.exports){module.exports={updateSchedule};return;}
  // Icon and tint travel together. Only these local designs can supply markup or colors.
  const categoryIcons = [
    ['cart','Groceries','#1164ff'], ['coffee','Coffee','#15cdb7'], ['bag','Shopping','#ff9d46'],
    ['car','Bus','#9878fc'], ['calendar','Calendar','#4dadf7'], ['heart','Health','#f86e87'],
    ['home','Home','#6477eb'], ['dining','Dining','#f36c42'], ['auto','Car','#14a4cf'],
    ['plane','Plane','#1689f2'], ['fuel','Fuel','#ed4e50'], ['suitcase','Travel','#9762e8'],
    ['bolt','Electricity','#f59c16'], ['water','Water','#2ca7eb'], ['wifi','Internet','#8066ee'],
    ['phone','Phone','#22ad87'], ['desktop','Technology','#537ade'], ['tools','Repairs','#7284a3'],
    ['briefcase','Work','#4474be'], ['book','Books','#18ab9b'], ['cap','Education','#8665f3'],
    ['baby','Childcare','#e169ae'], ['paw','Pets','#c78548'], ['gift','Gifts','#ef486c'],
    ['gym','Fitness','#26aa75'], ['music','Music','#e75394'], ['ticket','Entertainment','#ef883b'],
    ['gamepad','Games','#845bea'], ['shirt','Clothing','#4293ea'], ['scissors','Personal care','#ce63bd'],
    ['card','Card','#4a76ea'], ['wallet','Wallet','#1ca578'], ['bank','Bank','#697ca2'],
    ['savings','Savings','#ee6996'], ['tag','Tag','#2ba36a'], ['more','Other','#6382ae']
  ].map(([icon,label,color])=>({icon,label,color}));
  // These categories are projections of debts, never a second saved transaction.
  const paymentCategory={id:'debt-payments',name:'Debt payments',icon:'layers',color:'#9565e4'};
  const lendingCategory={id:'money-lent',name:'Money lent',icon:'bank',color:'#697ca2'};
  function spendingCategories(ledger,includeReceived=false){
    const extra=[paymentCategory,lendingCategory].filter(cat=>
      !ledger.categories.some(c=>c.id===cat.id)&&(
        ledger.budgets?.some(rule=>rule.categoryId===cat.id)||
        ledger.debts.some(d=>cat===paymentCategory?includeReceived||d.direction==='owe':d.direction==='owed'&&d.recordLending===true)));
    return extra.length?[...ledger.categories,...extra]:ledger.categories;
  }
  const byIcon=new Map([...categoryIcons,paymentCategory].map(c=>[c.icon,c]));
  function categoryStyle(category){
    let key=category?.icon;
    // Early custom categories all used an indistinguishable three-dot placeholder.
    if(key==='more'&&category.color==='#94a9c6'&&category.id!=='other'){
      const name=category.name.trim().toLowerCase();
      key=categoryIcons.find(c=>c.label.toLowerCase()===name)?.icon||'tag';
    }
    const {icon,color}=byIcon.get(key)||byIcon.get('tag');
    return {icon,color};
  }
  const categories = () => [
    ['groceries','Groceries','cart'], ['food','Food & coffee','coffee'], ['shopping','Shopping','bag'],
    ['transport','Transport','car'], ['subscriptions','Subscriptions','calendar'],
    ['health','Health','heart'], ['other','Other','more']
  ].map(([id,name,icon])=>({id,name,...categoryStyle({icon})}));
  function initialState() {
    return {
      version: 1, currency: 'SAR', theme: 'light', incomeEnabled: true, demo: false,
      categories: categories(), transactions: [], subscriptions: [], debts: [], budgets: [], budgetEnabled: false
    };
  }
  const cloud=window.CentletCloud;
  let state=cloud.user.ledger || initialState();
  function update(change,transactionId) {
    if(transactionId){
      // The editor changes exactly one transaction. Keep all other records
      // shared and keep the old snapshot intact until the server accepts it.
      const rows=state.transactions.slice(),index=rows.findIndex(r=>r.id===transactionId);
      if(index>=0)rows[index]=structuredClone(rows[index]);
      const next={...state,transactions:rows};
      change(next);
      const record=next.transactions.find(r=>r.id===transactionId)??null;
      return cloud.change(next,accept,{id:transactionId,record,create:index<0});
    }
    const next = JSON.parse(JSON.stringify(state));
    change(next);
    return replace(next);
  }
  function accept(next) {
    state = next;
    window.dispatchEvent?.(new Event('centlet-change'));
    return state;
  }
  function replace(next) {
    return cloud.change(next,accept);
  }
  const changeCurrency=request=>cloud.currency(request,accept);
  const hasRenewals=()=>state.subscriptions.some(s=>!s.paused&&s.automatic&&s.nextDue&&s.nextDue<=localDate());
  function recordAutomatic(draft) {
    if(!draft&&!hasRenewals())return 0;
    const today = localDate();
    let count = 0;
    function apply(next){
      const recorded=new Set(next.transactions.map(t=>t.occurrence).filter(Boolean));
      next.subscriptions.forEach(sub => {
        let safety = 0;
        if (sub.nextDue && !sub.anchorDay) sub.anchorDay = parseDate(sub.nextDue).getDate();
        while (!sub.paused && sub.automatic && sub.nextDue && sub.nextDue <= today && safety < 120) {
          const occurrence = `${sub.id}:${sub.nextDue}`;
          if (!recorded.has(occurrence)) {
            recorded.add(occurrence);
            next.transactions.push({ id: id(), postedAt:Date.now(), description: sub.name, categoryId: sub.categoryId, amount: sub.amount, date: sub.nextDue, type: 'expense', subscriptionId: sub.id, occurrence, automatic: true, attachments: [] });
            count++;
          }
          sub.nextDue = nextDate(sub.nextDue, sub.frequency, sub.anchorDay);
          safety++;
        }
      });
    }
    if(draft)apply(draft);else update(apply);
    return count;
  }
  window.CentletStore = { nonRecurring, entryTitle, get: () => state, update, replace, changeCurrency, initialState, categoryIcons, categoryStyle, spendingCategories, paymentCategory, lendingCategory, id, localDate, parseDate, addDays, addMonths, nextDate, monthsPerCycle, paidTotal, updateSchedule, dueAmount, recordAutomatic, hasRenewals };
})();
