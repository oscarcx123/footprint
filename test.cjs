const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

async function check(editing) {
  let zoom = 4, fineLoads = 0, changes = 0, saved;
  const visible = new Set(), nodes = {};
  const map = {
    setView:()=>map, getZoom:()=>zoom, closeTooltip(){},
    on:(event,fn)=>map.update=fn, hasLayer:l=>visible.has(l),
    addLayer(l){changes++; visible.add(l)}, removeLayer(l){changes++; visible.delete(l)}
  };
  const context = vm.createContext({
    document:{getElementById:id=>id==='editor-panel' && !editing ? null :
      nodes[id] ||= {value:'all',add(){},style:{}},createElement:()=>({style:{},append(...children){
        this.textContent = (this.textContent || '') + children.map(c=>c.textContent ?? c).join('');
      }})},
    Option:class {},matchMedia:()=>({matches:true}),console,alert:assert.fail,
    fetch:async (url,opts)=>{
      if(opts) saved = JSON.parse(opts.body);
      if(url.includes('jp_municipalities')) fineLoads++;
      return {ok:true,json:()=>url.startsWith('data/') ?
        {'310101':{dates:['2097-12']},'27100':{dates:['2098-01'],note:'fictional sample'}} : JSON.parse(fs.readFileSync('dist/'+url))};
    },
    topojson:{feature:(t,obj)=>obj.geometries},
    L:{map:()=>map,tileLayer:()=>({addTo(){}}),geoJSON:(features,options)=>{
      const items=features.map(feature=>{
        const item={feature,on:(event,fn)=>item[event]=fn};
        options.onEachFeature(feature,item);
        return item;
      });
      return {getLayers:()=>items,setStyle(){}};
    }}
  });
  const run = code=>vm.runInContext(code,context);
  await run(fs.readFileSync('src/main.js','utf8'));
  const layers = run('layers');
  const months = ['09','02','08','07','04','01','03','06','05'].map(m=>'2098-'+m);
  for (const [n,expected] of [
    [1,'2098-09'], [2,'2098-02, 2098-09'], [3,'2098-02, 2098-08, 2098-09'],
    [4,'2098-02, (2 more), 2098-09'], [9,'2098-01, (7 more), 2098-09']
  ]) assert.equal(run('formatDates('+JSON.stringify(months.slice(0,n))+')'),expected);
  assert.equal(fineLoads, Number(editing));
  if (editing) {
    assert(!layers.pref && visible.has(layers.jp));
    zoom=2; map.update();
    assert(visible.has(layers.jp));
    layers.jp.getLayers().find(i=>i.feature.properties.N03_007==='27100').click();
    nodes['field-note'].value='edited sample';
    await nodes.save.onclick();
    assert.equal(saved['27100'].note,'edited sample');
    assert.deepEqual(Object.keys(saved).sort(),['27100','310101']);
    return;
  }
  assert(visible.has(layers.pref));
  const p = "({properties:{N03_001:'大阪府'}})";
  assert.equal(run('style('+p+').color'),'#d9534f');
  assert.match(nodes.stats.textContent,/1\/47/);
  nodes.yearFilter.value='2097'; nodes.yearFilter.onchange();
  assert.equal(run('details('+p+'.properties).textContent'),'大阪府\n待探索');
  assert.equal(run('style('+p+').fillOpacity'),.12);
  assert.match(nodes.stats.textContent,/0\/1719/);
  nodes.yearFilter.value='2098'; nodes.yearFilter.onchange();
  assert.equal(run('details('+p+'.properties).textContent'),'大阪府\n已走过');
  assert.equal(run("details({N03_007:'27100',N03_003:'大阪市'}).textContent"),'大阪市\n2098-01\nfictional sample');
  run("visits['27100'].dates="+JSON.stringify([...months,'2097-03'])+";refresh()");
  assert.equal(run("details({N03_007:'27100',N03_003:'大阪市'}).textContent"),'大阪市\n2098-01, (7 more), 2098-09\nfictional sample');
  assert.equal(run("visits['27100'].dates.length"),10);
  zoom=6; map.update(); assert.equal(changes,2);
  zoom=7; map.update(); map.update(); await run('pending');
  assert(visible.has(layers.jp) && !visible.has(layers.pref));
  zoom=5; map.update(); zoom=8; map.update();
  assert.equal(fineLoads,1);
}
check(false).then(()=>check(true)).then(()=>console.log('Display and editor OK'));
