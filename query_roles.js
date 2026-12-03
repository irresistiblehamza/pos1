const { Client } = require('pg');
const client = new Client({ connectionString: process.env.DATABASE_URL });
client.connect();
client.query("SELECT id, name, company_id FROM roles WHERE company_id = 'f39dc5e9-c9b3-4a96-805e-4a0557d5e881'")
  .then(res => console.log(JSON.stringify(res.rows, null, 2)))
  .catch(e => console.error(e))
  .finally(() => client.end());
