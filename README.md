# 纸岸 PaperShore

数学、物理、地理、政治、生物、化学、历史七科，共 3,319 份试卷、67,258 道大题。按题目和小问的展示口径计 85,009 条。含原卷、题图、检索索引和已有答案、解析，无需重新抓取、OCR 或提取题目。

## 一键运行题库

仓库提供网站代码；[本版 GitHub Release](https://github.com/daichengze35-design/PaperShore/releases/tag/media-ff2df52d195c3789c87d) 提供完整题库。安装 Python 3.11 或更高版本，准备至少两个逻辑处理器，解压代码后预留 17 GiB 可用空间。

- **Windows**：安装带 `py` 启动器的 Python，双击 `start.cmd`，或在 PowerShell 运行 `.\start.cmd`。
- **Linux**：在项目根目录运行 `bash start.sh`。

首次运行会下载题库清单和 62 个分包，校验每个文件的 SHA-256，安装到 `.media/`。网络中断后重新运行，已通过校验的完整分包会跳过。终端显示网址后，打开 <http://127.0.0.1:8000/>。再次运行可以离线阅读，不需要账号或 API Key。按 Ctrl+C 停止。

### 启动参数

以下参数在两个平台通用，追加到启动命令后即可。

| 参数 | 用途 |
| --- | --- |
| `--port 8080` | 修改本机监听端口 |
| `--media 路径` | 指定题库安装目录；首次安装使用尚不存在的目录 |
| `--install-only` | 只安装数据，不启动网页服务 |
| `--verify` | 重新校验全部已安装文件 |
| `--bundles 路径` | 离线安装：先将同一 Release 的 `papershore-index.json.gz` 和 `papershore-media-001.tar` 至 `papershore-media-062.tar` 放到一个目录，直接指定该目录，无需手工解包。另预留分包本身占用的空间 |

## 账号、管理端与判卷

`web/` 为前端，`app/` 为账号、管理员和判卷服务，`server/visitors.py` 为可选的访客统计服务。运行题库不会启用这些服务，也不会连接原站的账号或短信服务。自托管账号与管理端需在 Linux（Windows 可使用 WSL2）设置 TLS、独立私有目录及短信服务，见 [服务部署](deploy/ACCOUNT.md)。

只读启动器仅监听本机。不要将仓库根目录、`.media/scoring/`、账号数据库或私有配置暴露为静态网站。

## 许可证

PaperShore 原创程序及项目有权按 GPL 许可的原创数据使用 [GNU GPL v3.0](LICENSE)。第三方原卷、题图和解析依原权利状态，随附不代表授予新的复制、再分发或改编许可。随附字体适用各自的 [SIL OFL](web/assets/fonts/)，平台标志适用各自商标条款。
