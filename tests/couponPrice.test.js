import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'vite'

const [{output}] = await build({configFile:false,logLevel:'silent',build:{
  write:false,lib:{entry:'src/lib/documentMail.ts',formats:['es'],fileName:'mail'}
}})
const {documentEmail,bookingEmail} = await import('data:text/javascript;base64,'+Buffer.from(output[0].code).toString('base64'))
const doc={documentType:'estimate',invoice:{taxRate:'8'},items:[{rate:'1249',quantity:1,type:'labor'}],payments:[]}
const coupon={code:'123456',expires_at:'2030-01-01',discount_type:'percent',discount:15}
test('booking offer shows tax-adjusted price and savings without editing the quote',()=>{
  const original=documentEmail(doc)
  const email=bookingEmail(original,coupon)
  for(const text of [email.textContent,email.htmlContent,JSON.stringify(email.couponRows)]){
    for(const part of ['Estimated total with coupon','$1,146.58','$202.34','$1,348.92']) assert(text.includes(part))
  }
  assert(!bookingEmail(original).htmlContent.includes('$1,146.58'))
  assert(!JSON.stringify(original.rows).includes('$1,146.58'))
})
test('fixed coupon follows existing discount and calculates remaining balance after payments',()=>{
  const invoice=documentEmail({...doc,documentType:'invoice',invoice:{discount:'249',taxRate:'8'},payments:[{amount:100}]})
  const mail=bookingEmail(invoice,{...coupon,discount_type:'dollar',discount:200})
  assert(mail.textContent.includes('Total with coupon  $864.00'))
  assert(mail.textContent.includes('Balance with coupon  $764.00'))
  assert(bookingEmail(invoice,{...coupon,discount_type:'dollar',discount:3000}).textContent.includes('Total with coupon  $0.00'))
})
