<p align="center">
  <img src="docs/images/banner.zh-CN.svg" alt="KDP Editor：在自己的电脑上写书、排版、出版" width="100%" />
</p>

<p align="center">
  <a href="README.md">English</a> · <b>简体中文</b>
</p>

# KDP Editor

**一个为小说作者准备的本地写作与出版工作台。** 新建一本书，或者把正在写的稿子直接导入进来；在像书页一样的编辑器里写作；按亚马逊 KDP 的要求做出版前检查；最后导出排好版的 **印刷 PDF、Word、EPUB 电子书或 Markdown**。页面尺寸、版式风格、首字下沉、页眉页码，都在导出时现场选择。

所有内容都在你自己的电脑上处理，稿子不会上传到任何地方。

<p align="center">
  <img src="docs/images/workflow.zh-CN.svg" alt="使用流程：新建或导入、写作、检查、导出" width="100%" />
</p>

## 主要功能

| 功能 | 说明 |
|---|---|
| **导入已有的稿子** | 支持 Word（`.docx` 和老版 `.doc`）、PDF、EPUB、Markdown 和纯文本。自动识别章节；导入 PDF 时会去掉页码、页眉和印刷目录页。 |
| **Markdown 不显示符号** | 粘贴或导入 Markdown，编辑器里直接是排好的文章，看不到 `#`、`**` 这些符号。需要时再导出成 Markdown，符号会保留。 |
| **像书一样的编辑器** | 富文本、场景分隔、装饰花纹、诗歌、手写便条、短信对话、脚注、图片和表格。故事看板可以记录每章的进度、视角、地点和笔记。 |
| **像出版社一样导出** | 每次导出都可以重新选择文件类型、页面尺寸和版式。书的内容不变，只改排版。 |
| **15 种页面尺寸** | 覆盖 KDP 常用平装尺寸（5×8、5.5×8.5、6×9 等），另有 16:9、4:3、9:16 手机竖屏和 A4。内侧装订边距会按页数自动加宽，符合 KDP 规则。 |
| **6 套版式风格** | 经典、现代、言情、惊悚、奇幻、文学，每套都有自己的章节开篇、装饰符号和字体。 |
| **导出前先看效果** | 预览直接用你书里第一章的真实正文，纸张按真实比例显示；还能逐页翻看最终 PDF 的每一页。 |
| **KDP 出版检查** | 缺作者、缺简介、空章节、不安全链接等问题会提前标出来，点一下就能跳到对应位置去改。 |

## 界面截图

### 书架
新建一本书、导入稿子，或者打开正在写的书。

![书架](docs/images/bookshelf.jpg)

### 编辑页
羊皮纸桌面上的一页稿纸，左边是章节，右边是工具。

![编辑页](docs/images/editor.jpg)

### 导出窗口
选文件类型、页面尺寸和版式。右侧预览用的是你的真实正文，能看到纸张形状和页边距。

![导出窗口](docs/images/export.jpg)

切换到 16:9 时，预览会变成宽屏的纸：

![16:9 页面的导出窗口](docs/images/export-16x9.jpg)

### 页面预览
和打印出来一模一样的每一页：章节开篇、首字下沉、场景分隔、页码。

![页面预览](docs/images/page-preview.jpg)

### KDP 检查与故事看板

| KDP 检查 | 故事看板 |
|---|---|
| ![KDP 检查](docs/images/kdp-check.jpg) | ![故事看板](docs/images/board.jpg) |

## 快速开始

需要 [Node.js](https://nodejs.org/) 20 或更高版本。

```bash
git clone https://github.com/saerda8/kdp-editor.git
cd kdp-editor/apps/kdp-editor
npm install
npx playwright install chromium   # 用于排版生成 PDF
npm run dev
```

打开 <http://127.0.0.1:5173/>。这条命令会同时启动编辑器和一个本地小服务（端口 `4317`），负责转换 Word/PDF 文件和排版 PDF。两者都只在你自己的电脑上运行。

## 导出格式说明

| 格式 | 得到什么 |
|---|---|
| **PDF** | 可直接印刷的内文：书名页、版权页、带真实页码的目录、左右页镜像边距、章节开篇、首字下沉、页眉和页码。在 Chromium 中用 [Paged.js](https://pagedjs.org/) 排版。 |
| **Word（.docx）** | 可继续编辑的稿件，页面尺寸、边距、章节标题、场景分隔、页眉页码都和选择一致。 |
| **电子书（.epub）** | 可重排的 EPUB，保留所选版式、章节开篇和场景分隔；字号交给读者自己调。 |
| **Markdown（.md）** | 带 `#`、`**`、`-` 标记的纯文本，任何文本编辑器都能打开。 |

## 开发

```bash
cd apps/kdp-editor
npm run typecheck                 # 类型检查
npm test -- --maxWorkers=2        # 1000 多项单元和组件测试
npm run build                     # 生产构建
npm run qa:toolbar                # 编辑器工具栏的浏览器检查
npm run qa:import                 # 导入流程的浏览器检查
```

目录结构：

```text
apps/kdp-editor/
  src/        React 应用：编辑器、书架、导入、导出、检查
  server/     本地服务：Word/PDF 导入、PDF 排版
  tests/      Vitest 测试
  scripts/    浏览器检查（Playwright）
docs/images/  README 配图
```

技术栈：React、TypeScript、Vite、Tiptap、Express、Paged.js、pdf.js、docx、mammoth、Playwright。

## 隐私

- 书保存在这台电脑的浏览器本地存储里。
- 本地服务只接受本机发来的请求，排版时不会访问任何外部资源。
- 除非你自己把导出的文件分享出去，否则什么都不会上传。

## 许可证

[MIT](LICENSE)：可以免费使用、修改和分享，商业用途也可以，只需保留版权声明。
