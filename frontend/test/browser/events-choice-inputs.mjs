import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:[
  '--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
]});
const host = process.env.TEST_ORIGIN || 'http://127.0.0.1:5173';
try {
  for (const viewport of [{width:390,height:700},{width:1366,height:768}]) {
    const page = await browser.newPage({viewport,reducedMotion:'reduce'});
    await page.context().grantPermissions(['camera'],{origin:host});
    const errors=[]; page.on('pageerror', e=>errors.push(e.message));
    const url=host+'/test/browser/events-choice-inputs.html';
    for (const create of [false,true]) {
      await page.goto(url+(create?'?mode=create':''));
      await page.locator('body[data-ready=true]').waitFor();
      if (!create) await page.getByRole('tab',{name:'Form',exact:true}).click();
      else for (const name of ['Approve each guest','Waitlist when full','Show who is going']) {
        const checkbox=page.getByRole('checkbox',{name,exact:true});
        const row=page.locator('label.ev-switch').filter({has:checkbox});
        const box=await checkbox.boundingBox(), copy=await row.locator('.ev-switch-copy').boundingBox();
        assert.ok(copy.x>box.x+box.width && Math.abs(copy.y+copy.height/2-box.y-box.height/2)<2,name);
        const checked=await checkbox.isChecked();
        await row.getByText(name,{exact:true}).click();
        assert.equal(await checkbox.isChecked(),!checked);
      }
      const options=page.getByRole('group',{name:'Options',exact:true});
      const add=options.getByRole('button',{name:'Add option',exact:true});
      const submit=page.getByRole('button',{name:create?'Save changes':'Save form',exact:true});
      assert.equal(await options.getByRole('textbox',{name:'Option 1',exact:true}).inputValue(),'Morning');
      assert.equal(await options.getByRole('textbox',{name:'Option 2',exact:true}).inputValue(),'Afternoon');
      await add.click();
      const third=options.getByRole('textbox',{name:'Option 3',exact:true});
      assert.equal(await third.evaluate(el=>el===document.activeElement),true);
      await third.fill('Evening');
      await options.getByRole('button',{name:'Remove option 2',exact:true}).click();
      assert.equal(await options.getByRole('textbox',{name:'Option 2',exact:true}).inputValue(),'Evening');
      await options.getByRole('textbox',{name:'Option 2',exact:true}).fill(' Morning ');
      await submit.click();
      assert.equal(await options.getByRole('textbox',{name:'Option 1',exact:true}).getAttribute('aria-invalid'),'true');
      assert.equal(await page.evaluate(()=>window.saved),undefined);
      await options.getByRole('textbox',{name:'Option 2',exact:true}).fill('Evening');
      for(let i=0;i<6;i++) await add.click();
      assert.equal(await add.isDisabled(),true);
      assert.equal(await options.getByRole('textbox').count(),8);
      await options.getByRole('textbox',{name:'Option 8',exact:true}).fill('Any time');
      await submit.click();
      const saved=await page.evaluate(()=>window.saved);
      assert.deepEqual((saved.form??saved.fields)[0].options,['Morning','Evening','Any time']);
    }
    await page.goto(url);
    await page.getByRole('tab',{name:'Check-in',exact:true}).click();
    await page.getByRole('button',{name:'Start camera',exact:true}).click();
    const stop=page.getByRole('button',{name:'Stop camera',exact:true});
    await stop.waitFor({state:'visible'});
    const [btn, x] = await Promise.all([stop.boundingBox(),stop.locator('svg').boundingBox()]);
    assert.ok(Math.abs(btn.x+btn.width/2-x.x-x.width/2)<1);
    assert.ok(Math.abs(btn.y+btn.height/2-x.y-x.height/2)<1);
    await stop.click();
    assert.equal(await stop.isVisible(),false);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log('Choice inputs, validation and exact scanner button alignment passed at 390px and 1366px.');
} finally { await browser.close(); }
