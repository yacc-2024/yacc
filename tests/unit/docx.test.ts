import { describe, it, expect, afterEach } from 'vitest'
import { parseDocx } from '../../src/lib/docx'

function fakeFile(name: string, bytes = 3): File {
  return {
    name,
    size: bytes,
    arrayBuffer: async () => new ArrayBuffer(bytes),
  } as unknown as File
}

afterEach(() => {
  delete (window as unknown as { mammoth?: unknown }).mammoth
})

describe('Word 导入解析', () => {
  it('按标题拆分章节', async () => {
    ;(window as unknown as { mammoth: unknown }).mammoth = {
      convertToHtml: async () => ({
        value: '<h1>第一章 夏日</h1><p>第一章正文。</p><p>第二段。</p><h2>第二章 来信</h2><p>第二章正文。</p>',
        messages: [],
      }),
    }
    const chapters = await parseDocx(fakeFile('test.docx'))
    expect(chapters).toHaveLength(2)
    expect(chapters[0].title).toBe('第一章 夏日')
    expect(chapters[0].content).toContain('第一章正文。')
    expect(chapters[1].title).toBe('第二章 来信')
    expect(chapters[1].content).toContain('第二章正文。')
  })

  it('没有标题样式时按「第X章」段落拆分', async () => {
    ;(window as unknown as { mammoth: unknown }).mammoth = {
      convertToHtml: async () => ({
        value: '<p>第一章 开端</p><p>正文一。</p><p>第二章 继续</p><p>正文二。</p>',
        messages: [],
      }),
    }
    const chapters = await parseDocx(fakeFile('test.docx'))
    expect(chapters).toHaveLength(2)
    expect(chapters[1].title).toBe('第二章 继续')
  })

  it('不支持 .doc，超过大小也会拒绝', async () => {
    await expect(parseDocx(fakeFile('old.doc'))).rejects.toThrow('另存为 .docx')
    await expect(parseDocx(fakeFile('big.docx', 2 * 1024 * 1024))).rejects.toThrow('1MB')
  })
})
