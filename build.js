const fs = require('node:fs');
const path = require('node:path');
const out = process.env.MAP_DIST || path.join(__dirname, 'dist');
for (const file of ['index.html', 'src/main.js', 'geojson']) {
  fs.cpSync(path.join(__dirname, file), path.join(out, file), {recursive:true});
}
fs.mkdirSync(path.join(out,'data'), {recursive:true});
fs.copyFileSync(process.env.MAP_VISITS || path.join(__dirname,'data/visits.json'), path.join(out,'data/visits.json'));

const topology = JSON.parse(fs.readFileSync(path.join(__dirname,'geojson/jp_municipalities.topojson')));
const index = {};
for (const {properties:p} of Object.values(topology.objects)[0].geometries) {
  if (!p.N03_007) continue;
  if (!p.N03_001 || (index[p.N03_007] && index[p.N03_007] !== p.N03_001)) throw Error('Invalid prefecture');
  index[p.N03_007] = p.N03_001;
}
fs.writeFileSync(path.join(out,'geojson/jp_index.json'), JSON.stringify(index));
