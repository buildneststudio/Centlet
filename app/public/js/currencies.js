'use strict';
// ISO 4217 List One, SIX (2026-09-17). Only codes with a defined minor unit
// are usable for a ledger. The client and server share this offline catalog.
(()=>{
  const groups={
    0: 'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF',
    2: 'AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BMD BND BOB BOV BRL BSD BTN BWP BYN BZD CAD CDF CHE CHF CHW CNY COP COU CRC CUP CVE CZK DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GTQ GYD HKD HNL HTG HUF IDR ILS INR IRR JMD KES KGS KHR KPW KYD KZT LAK LBP LKR LRD LSL MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PKR PLN QAR RON RSD RUB SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TOP TRY TTD TWD TZS UAH USD USN UYU UZS VED VES WST XAD XCD XCG YER ZAR ZMW ZWG',
    3: 'BHD IQD JOD KWD LYD OMR TND',
    4: 'CLF UYW'
  };
  const digits=new Map();
  for(const [places,group] of Object.entries(groups))
    for(const code of group.split(' '))digits.set(code,Number(places));
  const codes=Object.freeze([...digits.keys()].sort());
  const names=new Intl.DisplayNames('en',{type:'currency',fallback:'none'});
  const extra={XAD:'Arab Accounting Dinar',XCG:'Caribbean Guilder',ZWG:'Zimbabwe Gold',
    BOV:'Bolivian Mvdol',CHE:'WIR Euro',CHW:'WIR Franc',CLF:'Unidad de Fomento',
    COU:'Unidad de Valor Real',MXV:'Mexican Unidad de Inversión',USN:'US Dollar (next day)',
    UYI:'Uruguay Peso en Unidades Indexadas',UYW:'Unidad Previsional',VED:'Bolívar Soberano'};
  const options=codes.map(code=>[code,code+' · '+(extra[code]||names.of(code)||code)]);
  const formats=new Map();
  function money(code){
    if(!digits.has(code))throw Error('Unknown currency.');
    const places=digits.get(code);
    if(formats.has(places))return formats.get(places);
    const scale=10**places;
    const printer=new Intl.NumberFormat('en-US',{minimumFractionDigits:places,maximumFractionDigits:places});
    const format={
      step:(1/scale).toFixed(places),placeholder:(0).toFixed(places),places,
      format:units=>printer.format(units/scale),
      input:units=>units?(units/scale).toFixed(places):'',
      // Read the decimal string directly. Never round an extra digit away.
      parse(value){
        const text=String(value).trim();
        if(!/^(?:\d+\.?\d*|\.\d+)$/.test(text))return NaN;
        const [whole,fraction='']=text.split('.');
        if(/[1-9]/.test(fraction.slice(places)))return NaN;
        const units=Number(whole+fraction.slice(0,places).padEnd(places,'0'));
        return Number.isSafeInteger(units)?units:NaN;
      }
    };
    formats.set(places,Object.freeze(format));
    return format;
  }
  // Parse a manual rate as a fraction. Multiply in minor units and round
  // once at the destination precision, even for high-value records.
  function conversion(from,to,rate){
    if(typeof rate!=='string'||!/^\d{1,12}(?:\.\d{1,12})?$/.test(rate))
      throw RangeError('Enter a positive rate with up to 12 decimal places.');
    const [whole,part='']=rate.split('.');
    const numerator=BigInt(whole+part)*10n**BigInt(money(to).places);
    if(!numerator)throw RangeError('The exchange rate must be greater than zero.');
    const denominator=10n**BigInt(money(from).places+part.length);
    function convert(amount){
      const result=Number((BigInt(amount)*numerator+denominator/2n)/denominator);
      if(amount&&result===0)throw RangeError('An amount would round to zero. No records were changed.');
      if(result>100000000000)throw RangeError('A converted amount exceeds the record limit. No records were changed.');
      return result;
    }
    function record(kind,row){
      if(kind==='transactions'||kind==='subscriptions'||kind==='budgets')row.amount=convert(row.amount);
      else if(kind==='debts'){
        const original=row.original;
        row.original=convert(original);
        row.installment=convert(row.installment);
        if(row.schedule)row.schedule.paid=convert(row.schedule.paid);
        // Round cumulative payments so the parts continue to add up to
        // the converted total, even after hundreds of installments.
        let paid=0,converted=0;
        for(const payment of row.payments){
          paid+=payment.amount;
          const next=convert(paid);
          payment.amount=next-converted;
          if(payment.amount<=0)throw RangeError('A payment would round to zero. No records were changed.');
          converted=next;
        }
        if(paid<original&&converted>=row.original)
          throw RangeError('Rounding would settle an open debt. No records were changed.');
      }
    }
    return {convert,record,unchanged:numerator===denominator};
  }
  const catalog=Object.freeze({codes,options,money,conversion});
  if(typeof module!=='undefined'&&module.exports)module.exports=catalog;
  else window.CentletCurrencies=catalog;
})();
