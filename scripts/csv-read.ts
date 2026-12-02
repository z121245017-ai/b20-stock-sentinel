/** Independent acceptance reader for the documented nullable RFC 4180 dialect. */
export function decodeCsv(input:string):Record<string,string|null>[] {
  const records:(string|null)[][]=[]
  let row:(string|null)[]=[], cell='', quoted=false, inQuote=false
  function finishCell(){row.push(cell===''&&!quoted?null:cell);cell='';quoted=false}
  for(let i=0;i<input.length;i++){
    const ch=input[i]
    if(inQuote){if(ch==='"'){if(input[i+1]==='"'){cell+='"';i++}else inQuote=false}else cell+=ch;continue}
    if(ch==='"'){quoted=true;inQuote=true}
    else if(ch===',')finishCell()
    else if(ch==='\r'&&input[i+1]==='\n'){finishCell();records.push(row);row=[];i++}
    else cell+=ch
  }
  if (inQuote) throw Error('UNTERMINATED_CSV')
  if(row.length||cell||quoted){finishCell();records.push(row)}
  const headers=records.shift()??[]
  return records.map(r=>{if(r.length!==headers.length)throw Error('CSV_WIDTH');return Object.fromEntries(headers.map((k,i)=>[k as string,r[i]]))})
}
