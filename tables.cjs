const {Client}=require('pg');
const c=new Client({connectionString:process.env.DATABASE_URL});
c.connect().then(()=>c.query("select table_name from information_schema.tables where table_schema='public' order by 1")).then(r=>{console.log(r.rows.map(x=>x.table_name).join('\n'));return c.end()});
