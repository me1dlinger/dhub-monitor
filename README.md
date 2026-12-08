# Docker Hub Monitor

监控 Docker Hub 仓库的累计拉取量，按天归一化出「每日新增」并可视化展示。Flask + SQLite 单体应用：Web 与定时采集在同一个进程内运行，无需第二个守护进程。前端为无构建步骤的原生 HTML/CSS/JS，图表由内置 SVG 渲染器绘制，字体自托管。

## 截图


![仪表盘 · 亮色](docs/screenshots/dashboard-light.png)

![仪表盘 · 暗色](docs/screenshots/dashboard-dark.png)

![镜像管理](docs/screenshots/manage.png)

![刷新日志](docs/screenshots/logs.png)


## 功能

- 监控任意 Docker Hub 仓库（`namespace/name`），添加时校验仓库是否存在
- 累计拉取趋势、每日拉取速率、拉取分布、镜像排行
- 单镜像详情：累计趋势、每日速率、版本（标签）列表
- 采集日志：每次执行的来源、状态、耗时，可展开查看逐镜像结果
- 采集调度随进程启动，容器或服务器重启后自动恢复
- 浅色 / 深色主题，跟随系统偏好，可手动切换
- 访问密钥鉴权（可选）、登录限流、严格 CSP

## 快速开始

### 本地开发

```bash
pip install -r python/requirements.txt
cp .env.example python/.env
cd python
python app.py          # http://localhost:5000
```

启动即开始调度：首次采集在启动约 5 秒后执行，之后按 `REFRESH_INTERVAL` 或 `REFRESH_CRON` 重复。

## 配置

在 `.env` 中设置（完整列表见 `.env.example`）：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `AUTH_SECRET` | (空) | 访问密钥。留空则关闭鉴权（不建议公网使用）；Docker 部署时 compose 要求必须设置 |
| `REFRESH_INTERVAL` | 6 | 自动刷新间隔（小时） |
| `REFRESH_CRON` | (空) | 可选 crontab 表达式，覆盖 `REFRESH_INTERVAL` |
| `DEFAULT_DAYS` | 14 | 图表默认时间范围（天） |
| `FETCH_WORKERS` | 4 | 并发采集线程数 |
| `REQUEST_TIMEOUT` | 20 | Docker Hub 读超时（秒） |
| `DOCKER_HUB_TOKEN` | (空) | Docker Hub Personal Access Token，提高速率限制、减少限流（不能绕过网络封锁） |
| `DOCKER_HUB_API` | hub.docker.com/v2/repositories | 元数据端点，可指向自建网关 |
| `HTTP_PROXY` / `HTTPS_PROXY` | (空) | 出站代理，无法直连 Docker Hub 时使用 |
| `TZ` | Asia/Shanghai | 统计使用的时区 |

> 本地开发读取 `python/.env`；Docker 部署读取项目根目录 `.env`（compose 同时用于变量替换）。

刷新时刻规则：`REFRESH_INTERVAL` 能整除 24 时按整点触发（如 2 → 00:00、02:00 … 22:00），否则从进程启动时刻起按间隔触发；需要任意时刻用 `REFRESH_CRON`（5 段 crontab，优先于间隔）。修改后重启容器生效。

## 接口

| 路径 | 方法 | 鉴权 | 说明 |
|---|---|---|---|
| `/` `/manage` `/logs` | GET | 否 | 仪表盘 / 镜像管理 / 刷新日志 |
| `/api/auth/login` | POST | 否 | 密钥换取 token |
| `/api/auth/verify` | POST | 否 | 校验 token |
| `/api/health` | GET | 否 | 健康状态、调度心跳与下次采集时间 |
| `/api/overview` | GET | 是 | 仪表盘汇总数据（`?days=`） |
| `/api/images` | GET/POST | 是 | 列出 / 添加镜像 |
| `/api/images/:id` | DELETE | 是 | 移除镜像 |
| `/api/images/:id/refresh` | POST | 是 | 刷新单个镜像 |
| `/api/images/:id/tags` | GET | 是 | 标签列表（`?force=1` 强制刷新） |
| `/api/refresh` | POST | 是 | 全量刷新 |
| `/api/logs` | GET | 是 | 刷新日志 |

## 架构

```
.
├── docs/screenshots/     README 截图
└── python/
    ├── app.py             Web、JSON API、进程内调度
    ├── config.py          配置与时区
    ├── database.py        SQLite（WAL）读写
    ├── docker_service.py  Docker Hub 客户端
    ├── refresh.py         采集编排（跨进程锁 + 线程池）
    ├── scheduling.py      调度任务与领导者锁
    ├── lock.py            flock 跨进程锁
    ├── tests/             运行时测试
    ├── templates/         页面模板；_icons.html 为 Lucide sprite
    └── static/
        ├── css/style.css  设计令牌与组件
        ├── fonts/         自托管字体
        └── js/            common / charts / 页面脚本
```

**采集调度**：Web 进程启动时即注册调度任务（`scheduling.start_background`），因此不存在「只启动了主进程、忘了启动 scheduler」的状态。沉积的锁使用 `flock`，进程被杀死或容器重启时内核自动释放，不会留下僵尸锁导致后续采集被跳过。

**指标口径**：Docker Hub 只提供累计 `pull_count`。系统按本地自然日记录最后一次观测，并以「相邻观测日累计差值 ÷ 间隔天数」计算每日新增，因此漏采或停机不会产生虚假尖峰。同时拉取量被强制单调：读到 `0` 或比此前更低的值时沿用已确认的最高值，启动时也会自动修正历史数据。

> 拉取量只存在于 Docker Hub 的元数据 API，没有可直接替代的来源；若网络无法直连 `hub.docker.com`，需要配置代理。

## 安全

- `AUTH_SECRET` 无已知默认值，未配置即关闭鉴权；Docker compose 强制要求配置
- 恒定时间令牌比较、登录失败限流、严格 CSP 与安全响应头
- 输入校验与输出转义，容器以非 root 用户运行
