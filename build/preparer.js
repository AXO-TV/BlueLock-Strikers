// Lancé par GitHub avant la construction : un numéro de version plus grand à chaque fois.
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', 'package.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
data.version = data.version.replace(/\d+$/, String(Number(process.env.NUMERO) || 0));
fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
console.log(`Launcher ${data.version}`);
