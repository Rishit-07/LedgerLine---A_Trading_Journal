import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const url=(process.env.TEST_ORIGIN || 'http://127.0.0.1:5173')+'/test/browser/community-people-icons.html';
try{
  for(const width of [320,390,1280,1920]){
    const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
    await page.goto(url);
    const expectGlyph=async(control,glyph)=>{
      await control.locator('svg[data-auto-glyph="'+glyph+'"][aria-hidden="true"]').waitFor({state:'visible'});
      assert.equal(await control.locator('svg[data-auto-glyph]').count(),1);
      assert.equal(await control.getAttribute('data-compact-utility'),null);
    };
    for(const [label,glyph] of [['People','user'],['Clubs','users'],['Edit my portfolio','edit']]){
      await expectGlyph(page.getByRole('link',{name:label,exact:true}),glyph);
    }
    const view=label=>page.getByRole('button',{name:label,exact:true});
    for(const [label,glyph] of [['Discover','compass'],['From events','calendar'],['Connections','link']]){
      await expectGlyph(view(label),glyph);
    }
    const search=page.getByRole('searchbox',{name:'Search traders',exact:true});
    assert.equal(await search.locator('xpath=preceding-sibling::*').getAttribute('aria-hidden'),'true');
    const connected=page.getByRole('button',{name:'Connected · View connections',exact:true});
    await connected.waitFor();
    assert.match(await connected.getAttribute('class'),/is-connected/);
    assert.equal(await page.getByText('0-day journal streak',{exact:true}).count(),0);
    await page.getByText('Futures and risk management',{exact:true}).waitFor();
    await page.getByText('Met at Journal meetup · 2-day journal streak',{exact:true}).waitFor();
    assert(await page.evaluate(()=>Array.from(document.querySelectorAll('.community-person')).every(card=>{
      const {height,right}=card.getBoundingClientRect();
      return height<185&&right<=innerWidth&&card.scrollWidth<=card.clientWidth;
    })));
    await search.fill('Sample');
    assert.equal(await page.getByRole('heading',{name:'Another trader'}).count(),0);
    await expectGlyph(page.getByRole('link',{name:'Portfolio',exact:true}),'file');
    const connect=view('Connect');
    await expectGlyph(connect,'invite');
    await connect.click();
    const pending=page.getByRole('button',{name:'Invitation pending · View connections',exact:true});
    await pending.waitFor();
    assert.match(await pending.getAttribute('class'),/is-pending/);
    assert.deepEqual(await page.evaluate(()=>lastAction),{url:'/api/streak/friends/invite',body:{code:'demo'}});
    await search.clear();
    await pending.click();
    assert.equal(await view('Connections').getAttribute('aria-pressed'),'true');
    assert.equal(await view('Connections').evaluate(el=>document.activeElement===el),true);
    for(const [label,glyph] of [['Accept','check'],['Decline','close'],['Cancel invitation','close'],['End connection','out']]){
      await expectGlyph(view(label),glyph);
    }
    await view('Accept').click();
    const approved=page.locator('article').filter({has:page.getByRole('heading',{name:'Incoming trader'})}).getByText('Connected',{exact:true});
    await approved.waitFor();
    assert.match(await approved.getAttribute('class'),/is-connected/);
    assert.deepEqual(await page.evaluate(()=>lastAction),{url:'/api/streak/friends/accept',body:{id:'first'}});
    await view('From events').click();
    assert.equal(await view('From events').getAttribute('aria-pressed'),'true');
    await page.getByRole('heading',{name:'Sample trader'}).waitFor();
    await page.close();
  }
  console.log('Community People navigation, search, and connection icons passed on mobile and desktop.');
}finally{await browser.close()}
