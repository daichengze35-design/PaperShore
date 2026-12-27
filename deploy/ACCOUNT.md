# 自托管账号与管理员

题库启动器只启动只读站点。账号、后台和判卷在 Linux 上独立运行，不使用项目原站的数据库或密钥。本指南面向已有 TLS 反向代理的部署；Windows 主机可在 WSL2 中部署后端。不要把仓库根目录或服务状态目录映射为静态文件。

## 初始化

由专用的非 root 服务用户操作。先在项目根目录运行 `bash start.sh --install-only`，下载并校验本版的题库和评分依据。使用 Python 3.14 的独立虚拟环境，按 `deploy/requirements.txt` 安装依赖。启动器和服务使用同一个 `PAPERSHORE_MEDIA`，服务用户需要能读取该目录。

| 变量 | 用途 |
| --- | --- |
| `PAPERSHORE_STATE` | 私有服务目录，默认是仓库下的 `.state`；建议设置独立权属的目录 |
| `PAPERSHORE_ORIGIN` | 学生访问的 HTTPS 来源，不带末尾斜杠；与反向代理传入的 `Host` 一致 |
| `PAPERSHORE_MEDIA` | 判卷用的完整素材位置，默认是仓库下的 `.media` |

先运行虚拟环境的 Python，以 `-I -B app/service.py init` 初始化空账号库、删除记录、独立密码密钥并导入七科题目标识。再以 `-I -B app/service.py admin-init 管理员用户名` 交互配置后台密码。没有内置账号或密码。

在 `<PAPERSHORE_STATE>/.secrets/sms.json` 写入部署者自己的 `access_key_id`、`access_key_secret`、`sign` 和 `template`。目录权限为 `0700`，文件权限为 `0600`，由服务用户持有。短信模板需支持程序使用的验证码参数。不要把这份文件添加到 Git。

## 启动

- API：用同一虚拟环境的 Python 启动 `-I -B app/service.py api`，只监听 `127.0.0.1:8775`。TLS 反向代理负责将 `/api/account/v1/` 转发到该端口，保留公开 `Host`，覆盖 `X-Forwarded-For`、`X-Forwarded-Proto`。静态网站的 `/account` 指向 `web/account-ui/account.html`，全站和 API 使用同一来源。代理应限制上传不超过 25 MiB，关闭账密接口请求日志。
- 管理员：用同一虚拟环境的 Python 启动 `-I -B app/service.py admin`。在服务主机通过 `http://localhost:8776/` 访问，或使用 SSH 转发并从本机访问同一地址。不要对公网转发管理端。后台包括删除账号、修改模型设置和查看账户资料等敏感操作；限制操作者与物理主机访问。
- 判卷：可选。需要可用的模型命令、模型 API 与 Linux `bubblewrap` 沙箱。设置 `PAPERSHORE_MODEL_CLI` 和 `PAPERSHORE_MODEL_URL`，用后台私有配置或仅向工作进程传入 `ANTHROPIC_API_KEY`。运行虚拟环境的 Python `-I -B app/engine.py`，与 API 使用同一私有状态目录和服务用户。不要放宽沙箱以代替正常配置。默认评标使用兼容端点上的 `deepseek-flash`，部署者需验证自己的模型端点支持该模型与图像输入。

为常驻进程配置操作系统资源限制和服务隔离；CPU 与内存总用量保持在主机容量的 80% 以下。先用新建测试账号验证短信、资料和后台功能，再开放服务。上线判卷前告知用户答卷会提交给部署者配置的模型服务，并按自己的隐私政策处理数据。
