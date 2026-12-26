import { pages } from './app'

const signs=[['bold','**'],['italic','*'],['strike','~~'],['highlight','=='],['code','`']]
function leaf(n) {
  const {kind,date,until,url,target,name}=n.attrs
  if (n.isText) return n.text
  if (n.type.name==='hardBreak') return '  \n'
  if (kind==='url') return name?'['+name+']('+url+')':url
  if (kind==='page') return '<'+(pages.find(p=>p.id===target)?.name||'Deleted page')+'>'
  return (kind||'')+(date||'')+(until&&until!==date?'-'+until:'')
}
function inline(nodes,[[name,sign]=[],...rest]=signs) {
  if (!name) return nodes.map(leaf).join('')
  const has=n=>n.marks.some(m=>m.type.name===name), out=[]
  for (let i=0;i<nodes.length;) {
    const on=has(nodes[i]), start=i
    while (i<nodes.length&&has(nodes[i])===on) i++
    const text=inline(nodes.slice(start,i),rest)
    out.push(on?text.replace(/^(\s*)(.*\S)(\s*)$/s,(_,a,t,b)=>a+sign+t+sign+b):text)
  }
  return out.join('')
}
const kids=node=>node.content.content
const indent=(text,by)=>text.replace(/\n(?=.)/g,'\n'+' '.repeat(by))
const row=cells=>'| '+cells.join(' | ')+' |'
function block(node) {
  const {name}=node.type, {level,checked,start,source,caption}=node.attrs
  if (name==='heading') return '#'.repeat(level)+' '+inline(kids(node))
  if (node.type.spec.code) return '```\n'+node.textContent+'\n```'
  if (node.isTextblock) return inline(kids(node))
  if (name==='horizontalRule') return '---'
  if (name==='picture') return '!['+(caption||'Image')+']('+source+')'
  if (name==='blockquote') return blocks(node).replace(/^/gm,'> ').replace(/^> $/gm,'>')
  if (name==='table') {
    const rows=kids(node).map(r=>row(kids(r).map(c=>blocks(c).replace(/\s*\n\s*/g,' ').replace(/\|/g,'\\|'))))
    return [rows[0],row(kids(node.firstChild).map(()=>'---')),...rows.slice(1)].join('\n')
  }
  if (/List$/.test(name)) return kids(node).map((item,i)=>{
    const sign=name==='orderedList'?(start||1)+i+'. ':'- '
    return sign+(name==='taskList'?'['+(item.attrs.checked?'x':' ')+'] ':'')+indent(blocks(item,'\n'),sign.length)
  }).join('\n')
  return blocks(node)
}
export const blocks=(node,gap='\n\n')=>kids(node).map(block).join(gap).replace(/\n{3,}/g,'\n\n')
export function copied({content,openStart}) {
  let node=content
  while (openStart&&node.childCount===1&&!node.firstChild.isTextblock) node=node.firstChild.content
  const only=openStart&&node.childCount===1&&node.firstChild
  return only?only.type.spec.code?only.textContent:inline(kids(only)):blocks({content})
}

const item=/^(\s*)([-*+]|\d+[.)])\s+(?:\[([ xX])\](?:\s+|$))?(.*)$/, rich=/(\*\*|__|~~|==|`)\S.*?\1|(?<![\w*])\*[^\s*]([^*\n]*[^\s*])?\*(?!\w)|\[[^\]\n]+\]\(https?:/
const spans=text=>{
  const held=[], hold=html=>'\u0001'+(held.push(html)-1)+'\u0001', chip=(kind,data)=>hold('<span data-kind="'+kind+'"'+data+'></span>')
  return escapeHtml(text)
    .replace(/`([^`]+)`/g,(_,t)=>hold('<code>'+t+'</code>'))
    .replace(/!?\[([^\]]+)\]\((https?:[^\s)]+)[^)]*\)/g,(_,name,url)=>chip('url',' data-url="'+url+'" data-name="'+name.replace(/\u0001(\d+)\u0001/g,(_,i)=>held[i].replace(/<[^>]+>/g,''))+'"'))
    .replace(/(?<![\w@])(@@|@!|@)(\d{4}-\d\d-\d\d)(?:-(\d{4}-\d\d-\d\d))?(?![\w-])/g,(_,kind,a,b)=>chip(kind,' data-date="'+a+'" data-until="'+(b||a)+'"'))
    .replace(/&lt;([^&\n]+)&gt;/g,(all,name)=>{
      const page=pages.find(p=>p.name.toLowerCase()===name.toLowerCase())
      return page?chip('page',' data-target="'+page.id+'"'):all
    })
    .replace(/(\*\*|__)(\S|\S.*?\S)\1/g,'<strong>$2</strong>')
    .replace(/(?<!\w)\*([^\s*]|[^\s*][^*]*?[^\s*])\*(?!\w)|(?<!\w)_([^\s_]|[^\s_][^_]*?[^\s_])_(?!\w)/g,(_,a,b)=>'<em>'+(a||b)+'</em>')
    .replace(/~~(\S|\S.*?\S)~~/g,'<s>$1</s>').replace(/==(\S|\S.*?\S)==/g,'<mark>$1</mark>')
    .replace(/\u0002/g,'<br>').replace(/\u0001(\d+)\u0001/g,(_,i)=>held[i])
}
const cells=line=>line.trim().replace(/^\||(?<!\\)\|$/g,'').split(/(?<!\\)\|/).map(t=>spans(t.trim().replace(/\\\|/g,'|')))
export const marked=(text,inside)=>rich.test(text)||(!inside||text.includes('\n'))&&/^\s*(#{1,6}\s|[-*+]\s+\S|\d+[.)]\s|>\s|```|\|.+\|\s*$|(-{3,}|\*{3,})\s*$)/m.test(text)
export function toHtml(text) {
  const lines=Array.isArray(text)?text:text.replace(/[\u0001\u0002]/g,'').replace(/\r\n?/g,'\n').replace(/ {2,}\n(?=\S)/g,'\u0002').split('\n')
  let out='', i=0
  const take=test=>{ const start=i; while (i<lines.length&&test(lines[i])) i++; return lines.slice(start,i) }
  while (i<lines.length) {
    const line=lines[i], fence=line.match(/^\s*(```+|~~~+)/), head=line.match(/^(#{1,6})\s+(.*?)(\s+#+)?$/), first=line.match(item), image=line.trim().match(/^!\[(.*?)\]\((fbimg:[\w-]+)\)$/)
    if (!line.trim()) i++
    else if (fence) {
      i++
      out+='<pre><code>'+escapeHtml(take(l=>!l.trim().startsWith(fence[1])).join('\n'))+'</code></pre>'
      i++
    } else if (head) { out+='<h'+head[1].length+'>'+spans(head[2])+'</h'+head[1].length+'>'; i++ }
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out+='<hr>'; i++ }
    else if (image) { out+='<figure source="'+image[2]+'"'+(image[1]&&image[1]!=='Image'?' caption="'+escapeHtml(image[1])+'"':'')+'></figure>'; i++ }
    else if (/^\s*>/.test(line)) out+='<blockquote>'+toHtml(take(l=>/^\s*>/.test(l)).map(l=>l.replace(/^\s*> ?/,'')))+'</blockquote>'
    else if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows=take(l=>/^\s*\|.*\|\s*$/.test(l)), headed=/^[\s|:-]+$/.test(rows[1]||'')
      const wide=Math.max(...rows.map(r=>cells(r).length))
      out+='<table>'+rows.filter((_,n)=>!headed||n!==1).map((r,n)=>'<tr>'+Array.from({length:wide},(_,c)=>{
        const tag=headed&&!n?'th':'td'
        return '<'+tag+'><p>'+(cells(r)[c]||'')+'</p></'+tag+'>'
      }).join('')+'</tr>').join('')+'</table>'
    } else if (first) {
      const kind=m=>/\d/.test(m[2])?'ol':m[3]?'task':'ul', type=kind(first), depth=first[1].length
      const tag=type==='ol'?'ol':'ul'
      out+='<'+tag+(type==='task'?' data-type="taskList"':type==='ol'?' start="'+parseInt(first[2])+'"':'')+'>'
      for (let m;i<lines.length&&(m=lines[i].match(item))&&kind(m)===type&&m[1].length<=depth+1;) {
        i++
        const rest=take(l=>!l.trim()?/^\s{2,}\S/.test(lines[i+1]||''):l.search(/\S/)>depth+1), cut=Math.min(...rest.filter(l=>l.trim()).map(l=>l.search(/\S/)))
        out+='<li'+(m[3]?' data-type="taskItem" data-checked="'+(m[3]!==' ')+'"':'')+'><p>'+spans(m[4])+'</p>'+toHtml(rest.map(l=>l.slice(cut)))+'</li>'
        const next=lines.findIndex((l,n)=>n>=i&&l.trim())
        if (item.test(lines[next])) i=next
      }
      out+='</'+tag+'>'
    } else { out+='<p>'+spans(lines.length>1?line.trim():line)+'</p>'; i++ }
  }
  return out
}
