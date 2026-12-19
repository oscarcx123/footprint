const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const path = require('node:path');

async function check(browser, editor) {
  const root = process.env.TEST_ENGINE || process.cwd();
  const port = '39873';
  const server = spawn(process.execPath, [path.join(root,'scripts/editor_server.js'), ...(editor ? [] : ['--preview'])],
    {env:{...process.env,PORT:port},windowsHide:true});
  const errors = [];
  let requests = 0;
  try {
    await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Server exited')})]);
    const page = await browser.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    page.on('dialog',async d=>{errors.push(d.message()); await d.dismiss()});
    await page.route('**/*',route=>{
      const u = new URL(route.request().url());
      if (u.hostname === 'unpkg.com') {
        const file = u.pathname.includes('topojson') ? 'topojson-client/dist/topojson-client.min.js' :
          'leaflet/dist/'+path.basename(u.pathname);
        return route.fulfill({path:require.resolve(file)});
      }
      if (u.hostname !== '127.0.0.1') return route.abort();
      if (u.pathname.endsWith('visits.json')) return route.fulfill({json:{'310101':{dates:['2098-03']},'27100':{dates:['2099'],note:'架空のテスト記録'.repeat(200)}}});
      if (u.pathname.includes('jp_municipalities')) requests++;
      return route.continue();
    });
    await page.goto('http://127.0.0.1:'+port);
    await page.waitForFunction(()=>typeof layers!=='undefined' && layers.cn && map.hasLayer(layers.cn),null,{timeout:5000});
    const measure = (id,name)=>page.evaluate(([id,name])=>{
      const layer = layers[id].getLayers().find(l=>title(l.feature.properties)===name);
      layer.openTooltip();
      const n = layer.getTooltip().getElement().firstChild;
      const heading = n.querySelector('strong');
      const body = n.querySelector('span');
      if (id === 'pref' && n.textContent !== name+'\n'+(name==='大阪府'?'已走过':'待探索')) {
        throw Error('Expected exactly two lines for prefecture');
      }
      const weights = [heading,body].map(el=>getComputedStyle(el).fontWeight);
      const dated = name === '大阪市' || name === '上海市';
      const note = n.querySelector('div');
      if (dated && (parseFloat(getComputedStyle(body).fontSize) >= parseFloat(getComputedStyle(heading).fontSize)
          || getComputedStyle(body).color !== 'rgb(0, 0, 0)' || getComputedStyle(body).borderBottomWidth !== '0px')) {
        throw Error('Date typography');
      }
      if (name === '大阪市') {
        const css = getComputedStyle(note);
        if (css.borderTopWidth !== '1px' || css.fontWeight !== '400' || css.color !== 'rgb(38, 52, 67)' ||
            note.getBoundingClientRect().top <= body.getBoundingClientRect().bottom || n.scrollHeight <= n.clientHeight)
          throw Error('Long note layout');
      } else if (note) throw Error('Unexpected note');
      if (weights.join('/') !== (dated ? '700/500' : '700/400') || heading.textContent !== name ||
          heading.getClientRects().length !== 1 || body.children.length) {
        throw Error('Unexpected tooltip layout or weights: '+weights);
      }
      const result = [n.clientWidth,n.clientHeight,n.scrollWidth];
      layer.closeTooltip();
      return result;
    },[id,name]);
    // Pick unvisited controls from the boundaries, without extra visit fixtures.
    const [control,region] = await page.evaluate(()=>['cn','pref'].map(id=>{
      const item = layers[id]?.getLayers().find(l=>{
        const p = l.feature.properties;
        return !active.has(key(p)) && title(p).length === 3;
      });
      return item && title(item.feature.properties);
    }));
    const short = await measure('cn',control);
    await measure('cn','上海市');
    if (!editor) {
      await measure('pref','大阪府');
      assert.deepEqual(await measure('pref',region),short);
    }
    const palette = await page.evaluate(()=>{
      const layer = layers.cn.getLayers().find(l=>!active.has(key(l.feature.properties)));
      layer.openTooltip();
      return [layer.options.color,layer.options.fillOpacity];
    });
    assert.deepEqual(palette,['#3388ff',.12]);
    for (const z of [6,7,6,7,6]) {
      const state = await page.evaluate(async z=>{
        map.setView([34.69,135.50],z,{animate:false});
        await pending;
        return [!!layers.jp && map.hasLayer(layers.jp),!!layers.pref && map.hasLayer(layers.pref)];
      },z);
      console.log(z,state,errors);
      assert.deepEqual(errors,[]);
      assert.deepEqual(state,[editor || z>=7,!editor && z<7]);
      if (state[0]) {
        assert.deepEqual(await page.evaluate(()=>{
          const l = layers.jp.getLayers().find(l=>l.feature.properties.N03_007==='27100');
          return [l.options.color,l.options.fillOpacity];
        }),['#d9534f',.6]);
        const [w,h,scroll] = await measure('jp','大阪市');
        console.log('long',w,h,scroll);
        assert(w>=160 && w<=420 && h<=205 && scroll<=w+1);
      }
    }
    assert(short[0]>=36 && short[1]<60);
    // Keep the real pointer over central Osaka throughout the zoom changes.
    await page.evaluate(()=>map.setView([34.69,135.50],12,{animate:false}));
    await page.mouse.move(640,360);
    for (const z of [12,13,14,12,13]) {
      const result = await page.evaluate(z=>{
        map.setZoom(z,{animate:false});
        const city = layers.jp.getLayers().find(l=>l.feature.properties.N03_007==='27100');
        const svg = city.getElement();
        const other = layers.cn.getLayers().find(l=>!active.has(key(l.feature.properties)));
        return [document.elementFromPoint(640,360)===svg,+svg.getAttribute('stroke-width'),
          +svg.getAttribute('fill-opacity'),other.options.fillOpacity];
      },z);
      assert.deepEqual(result,[true,2,z>=13?0:.8,z>=13?0:.12]);
    }
    await page.mouse.click(640,360);
    if (editor) {
      assert.equal(await page.textContent('#panel-title'),'大阪市');
      await page.click('#close');
    } else await page.waitForFunction(()=>map.getZoom()<13);
    await page.mouse.move(10,10);
    await page.evaluate(()=>map.setZoom(12,{animate:false}));
    assert.equal(await page.evaluate(()=>layers.jp.getLayers().find(l=>l.feature.properties.N03_007==='27100').options.fillOpacity),.6);
    assert.equal(requests,1);
    await page.evaluate(()=>layers.cn.getLayers()[0].openTooltip());
    await page.selectOption(editor?'#countryFilterEditor':'#countryFilter','cn');
    await page.locator('.leaflet-tooltip').first().waitFor({state:'detached',timeout:2000});
    if (!editor) await page.selectOption('#yearFilter','2099');
    assert.deepEqual(errors,[]);
    await page.close();
  } finally {if (server.exitCode === null) {server.kill(); await once(server,'exit')}}
}
(async()=>{
  const browser = await chromium.launch({channel:'chrome'});
  try {await check(browser,false); await check(browser,true)}
  finally {await browser.close()}
})();
