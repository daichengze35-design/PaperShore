# 纸岸 PaperShore

[线上网站](https://papershore.cn/) · 数学、物理、地理、政治题库

本仓库包含网站和完整的可用题库：48,458 条题目记录，以及现有的原卷、题图、附件和答案。下载后不需要重新找题、导入数据库、安装前端依赖或构建。物理题库包含 62 道可交互运动演示。

## 下载并运行

需要 Git、Python 3 和现代浏览器。下载体积为数 GiB，请预留足够空间存放工作目录和 `.git` 对象。

```sh
git clone --depth 1 https://github.com/daichengze35-design/PaperShore.git
cd PaperShore
python3 -m http.server 8000 --bind 127.0.0.1
```

打开 <http://127.0.0.1:8000/>。Windows 可使用 `py -3 -m http.server 8000 --bind 127.0.0.1`，也可双击 `start.cmd`。不要用 `file://` 直接打开 HTML：逐题内容和搜索索引需要通过 HTTP 加载。

## 目录

| 路径 | 内容 |
| --- | --- |
| `index.html`、`math.html`、`physics.html`、`geography.html`、`politics.html` | 首页和四科题库入口 |
| `assets/` | 样式、浏览器脚本、物理动画模块和字体许可 |
| `data/lazy/` | 当前版目录、全文索引和按试卷分片的运行时题库；它不是可丢弃的构建缓存 |
| `data/exam/`、`data/mock/` | 高考与模考原始题库、试卷及现有题图和答案 |
| `pages/`、`data/answers/` | 地理卷扫描页和答案图 |
| `resources/`、`reprints/` | 地理卷原卷和附件 |
| `server/visitors.py` | 可选访客统计服务；本地预览不需要启动 |

四科页面先加载试卷目录，打开题目时再加载对应试卷，首次搜索时才加载全文索引。难度按科目依据题面规则估计，并非考生正确率；「待核」表示无法从现有题面可靠定级。

## 部署

将五个 HTML 入口及 `assets/`、`data/`、`pages/`、`resources/`、`reprints/` 放到静态服务器的网站根目录，保留相对结构。部分 URL 从域名根路径解析，不能直接放在 `/PaperShore/` 子目录。服务器应为 `.js` 返回 JavaScript MIME 类型，并把 `.json.gz` 作为独立文件提供；浏览器不支持直接解压时会请求同目录下的 `.json`。无需部署备份、构建目录、`.git/` 或私有服务器配置。

若需重现访客统计，将 `server/visitors.py` 放在静态根目录之外，另选路径存放 SQLite 数据库。它仅监听本机，通过 HTTPS 站点将同源的 `/api/visitors` 代理到服务；未配置时，题库照常运行，访客数不显示。

## 资料权利

原卷、题图、解析等资料各自的权利归原权利人；随附文件不因此获得另行复制或再发布的许可。字体许可见 `assets/fonts/` 下的许可文件。
