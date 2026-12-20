// Test helper. Columns passed in `columns` are enforced like the real schema.
// In-memory stand-in for the supabase client, enough for route tests.
// Caps every read at 1000 rows, like the hosted API.
const crypto=require('crypto');
module.exports=function makeFake(tables={}, columns={}){
  const db={tables,log:[],failOn:{}};
  class Q{constructor(t){this.t=t;this.f=[];this.op='select';this.ord=[];}
    select(cols='*',o={}){this.cols=cols;this.o=o;this.ret=true;return this}
    insert(v){this.op='insert';this.v=v;this.ret=false;return this}
    upsert(v){this.op='insert';this.v=v;return this}
    update(v){this.op='update';this.v=v;this.ret=false;return this}
    delete(){this.op='delete';return this}
    eq(c,v){this.f.push([c,r=>r[c]===v]);return this} neq(c,v){this.f.push([c,r=>r[c]!==v]);return this}
    is(c,v){this.f.push([c,r=>(r[c]??null)===v]);return this} in(c,v){this.f.push([c,r=>v.includes(r[c])]);return this}
    ilike(c,v){const s=v.replace(/%/g,'').toLowerCase();this.f.push([c,r=>String(r[c]).toLowerCase().includes(s)]);return this}
    or(s){this.orStr=s;db.log.push({or:s});return this}
    order(c,o={}){this.ord.push([c,o.ascending!==false]);return this} limit(n){this.lim=n;return this}
    range(a,b){this.rg=[a,b];return this} single(){this.one=1;return this} maybeSingle(){this.one=2;return this}
    run(){
      if(db.failOn[this.t+':'+this.op])return{data:null,error:{message:'forced failure'}};
      const known=columns[this.t];
      if(known)for(const[c]of this.f)if(!known.includes(c))return{data:null,error:{code:'42703',message:`column ${this.t}.${c} does not exist`}};
      const T=db.tables[this.t]??=[];
      if(this.op==='insert'){const rows=[].concat(this.v).map(v=>({id:crypto.randomUUID(),created_at:new Date().toISOString(),...v}));
        if(known)for(const r of rows)for(const k of Object.keys(r))if(!known.includes(k))return{data:null,error:{message:`column ${k} does not exist`}};
        T.push(...rows);db.log.push({t:this.t,op:'insert',rows});return{data:this.one?rows[0]:rows,error:null}}
      let rows=T.filter(r=>this.f.every(([,fn])=>fn(r)));
      if(this.op==='update'){rows.forEach(r=>Object.assign(r,this.v));return this.one?{data:rows[0]??null,error:rows[0]?null:{message:'no rows'}}:{data:rows,error:null}}
      if(this.op==='delete'){db.tables[this.t]=T.filter(r=>!rows.includes(r));return{data:null,error:null}}
      for(const[c,asc]of[...this.ord].reverse())rows=[...rows].sort((a,b)=>(a[c]>b[c]?1:a[c]<b[c]?-1:0)*(asc?1:-1));
      const count=rows.length; if(this.rg)rows=rows.slice(this.rg[0],this.rg[1]+1); if(this.lim)rows=rows.slice(0,this.lim);
      rows=rows.slice(0,1000).map(r=>({...r}));
      if(this.one)return rows.length?{data:rows[0],error:null}:{data:null,error:this.one===1?{message:'no rows'}:null};
      return{data:rows,count,error:null}}
    then(a,b){return Promise.resolve().then(()=>this.run()).then(a,b)}}
  db.client={from:t=>new Q(t),auth:{getUser:async tok=>({data:{user:db.users?.[tok]||null},error:null})},
    storage:{from:()=>({createSignedUrl:async p=>({data:{signedUrl:'https://x/'+p}}),upload:async()=>({error:null})})}};
  return db;};
