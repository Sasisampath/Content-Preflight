const {test,expect}=require('@playwright/test');
const fs=require('node:fs/promises');
const path=require('node:path');
const {PDFDocument}=require('../packages/preflight-engine/node_modules/pdf-lib');
const fixture=name=>path.resolve('packages/preflight-engine/demo-workspace/files',name);
const button=(d,name)=>d.getByRole('button',{name,exact:true});
async function exported(page,b){
 const ready=page.waitForEvent('download');await b.click();const dl=await ready;return fs.readFile(await dl.path(),'utf8');
}
test.beforeEach(async({page})=>{await page.emulateMedia({reducedMotion:'reduce'});await page.goto('/app.html');});
test('sample PDF, live reviewer price, abstention and reset',async({page},info)=>{
 await page.getByRole('link',{name:'Try the live demo',exact:true}).click();
 const d=page.getByRole('dialog');await expect(d.getByLabel('Authoritative document')).toHaveValue(/doc_/);
 await expect(d.getByText('Review 31 extracted facts')).toBeVisible();await button(d,'Scan documents').click();
 await d.getByRole('button',{name:/tessera-relay-sales-brochure.pdf/}).click();
 await expect(d.getByText('Original PDF · page 6 of 12')).toBeVisible();
 await expect(d.locator('mark').first()).toContainText('$45');
 await button(d,'Approve and re-scan').first().click();
 const patch=JSON.parse(await exported(page,button(d,'Download PDF review patch · tessera-relay-sales-brochure.pdf')));
 expect(patch.corrections[0]).toMatchObject({page:6,with:expect.stringContaining('$49')});
 await d.getByLabel('Growth monthly price').fill('57');await button(d,'Update price and re-scan').click();
 await expect(d.getByText('Reviewer-approved change awaiting source correction',{exact:true})).toBeVisible();
 const ids=await d.locator('[data-changed-finding]').evaluateAll(els=>els.map(e=>e.dataset.changedFinding));expect(new Set(ids).size).toBe(5);
 await d.getByLabel('Verify an answer').fill('What is the refund policy?');await button(d,'Verify answer').click();
 await expect(d.locator('section h3')).toHaveText('insufficient evidence');
 await d.locator('h3').filter({hasText:'Content impact map'}).scrollIntoViewIfNeeded();
 await page.screenshot({path:path.join(process.env.PREFLIGHT_SHOTS||'test-results',info.project.name+'.png')});
 await button(d,'Reset workspace').click();await expect(d.getByText('Start a review')).toBeVisible();await expect(d.locator('[data-changed-finding]')).toHaveCount(0);
});
test('unfamiliar PDF, HTML and text upload, genuine corrections, verified answer and ingestion failures',async({page})=>{
 await page.getByRole('link',{name:'Upload documents'}).click();const d=page.getByRole('dialog');
 const claim=n=>'The Growth plan costs $'+n+' per user per month when billed monthly.';
 const pdf=await PDFDocument.create();pdf.addPage().drawText(claim(91),{x:20,y:600,size:12});pdf.addPage();
 const html='<html><body><h1>Kestrel Desk</h1><p class="billing">'+claim(63)+'</p></body></html>';
 const scan='signed-reseller-addendum-scan.pdf';
 await d.locator('input[type=file]').setInputFiles([
 {name:'policy.txt',mimeType:'text/plain',buffer:Buffer.from('KESTREL DESK — APPROVED FACT SHEET\n\nPRICING\n\n'+claim(77))},
 {name:'partner.html',mimeType:'text/html',buffer:Buffer.from(html)},
 {name:'guide.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())},
 {name:scan,mimeType:'application/pdf',buffer:await fs.readFile(fixture(scan))},
 {name:'broken.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\ninvalid document without objects')},
 {name:'other.docx',mimeType:'application/octet-stream',buffer:Buffer.from('abc')}
 ]);
 for(const [name,status] of [['guide.pdf','partial'],[scan,'ocr required'],['broken.pdf','error'],['other.docx','unsupported']])await expect(d.locator('summary').filter({hasText:name})).toContainText(status);
 await d.getByText(scan+' · ocr required',{exact:true}).click();await expect(d.locator('details[open] pre')).toHaveText('No extracted text');
 await d.getByLabel('Authoritative document').selectOption({index:1});await expect(d.getByText('Review 1 extracted facts')).toBeVisible();
 await button(d,'Scan documents').click();
 await d.getByRole('button',{name:/partner.html.*conflict/}).click();await expect(d.locator('del')).toHaveText(claim(63));await button(d,'Approve and re-scan').click();
 expect(await exported(page,button(d,'Download revision · partner.html'))).toBe(html.replace('$63','$77'));
 await d.getByRole('button',{name:/guide.pdf.*conflict/}).click();
 await expect(d.getByText('Original PDF · page 1 of 2')).toBeVisible();await expect(d.locator('mark').first()).toHaveText(claim(91));await button(d,'Approve and re-scan').click();
 await d.getByLabel('Verify an answer').fill('How much does the Growth plan cost when billed monthly?');await button(d,'Verify answer').click();
 await expect(d.locator('section h3')).toHaveText('verified');await expect(d.locator('section')).toContainText('$77');await expect(d.locator('section blockquote').first()).toBeVisible();
 expect(JSON.parse(await exported(page,button(d,'Export report'))).verification.status).toBe('verified');
});
