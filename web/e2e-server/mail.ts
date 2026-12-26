import { createServer } from 'node:net'

/** Just enough SMTP to receive the messages the server really sends. */
export function mailbox(port: number): { links: string[]; close: () => void } {
  const links: string[] = []
  const srv = createServer((s) => {
    let data = false
    let buf = ''
    s.on('error', () => undefined)
    s.write('220 test\r\n')
    s.on('data', (d) => {
      buf += d.toString()
      for (;;) {
        const end = data ? buf.indexOf('\r\n.\r\n') : buf.indexOf('\r\n')
        if (end < 0) return
        const part = buf.slice(0, end)
        buf = buf.slice(end + (data ? 5 : 2))
        if (data) {
          const text = part.replace(/=\r\n/g, '').replace(/=3D/g, '=')
          links.push(...(text.match(/http:\/\/localhost\S+#\S+/g) ?? []))
          data = false
          s.write('250 ok\r\n')
        } else if (/^data/i.test(part)) {
          data = true
          s.write('354 go\r\n')
        } else if (/^quit/i.test(part)) s.end('221 bye\r\n')
        else s.write('250 ok\r\n')
      }
    })
  }).listen(port, '127.0.0.1')
  return { links, close: () => srv.close() }
}
