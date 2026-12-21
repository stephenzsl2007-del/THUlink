# THUlink 1.9.4

清华大学学生使用的非官方 macOS 客户端。原生应用使用 Swift、AppKit 和 WebKit。本地页面使用 HTML、CSS 和普通 JavaScript，无需自建中转服务、npm 或第三方运行时。日常使用见[使用说明](使用说明.md)。

## 安装

[下载 Mac 版](https://github.com/stephenzsl2007-del/THUlink/releases/latest)适用于 Apple 芯片的 Mac，需 macOS 14 或更高版本。解压后将 THUlink.app 放入「应用程序」。发行包使用本地临时签名，未经 Apple 公证。如果系统阻止启动，或需要在 Intel Mac 上使用，可以按[构建说明](#构建)在本机编译。

首次打开后，点「登录并同步」连接学校。应用可以同步课程、课表、作业与公告，查看和下载附件，办理图书馆预约，并在服务大厅查询空闲教室等校园信息。学校账号、个人课程记录和登录状态不随软件分发。

## 统一登录

「登录并同步」选择五个独立来源，复用 THUlink 的学校 WebKit 环境。交互登录时在同一个窗口完成认证，再自动读取其余来源。定时任务不弹出登录窗口。预约只同步座位记录页和未来七天的研读间地点、时间与状态，不保存成员和取消凭据。手动操作仍在最终确认时重新核对。

设计参考 [THU Info 的登录界面](https://github.com/thu-info-community/thu-info-app/blob/HEAD/apps/thu-info-app/src/ui/settings/login.tsx)和[图书馆模块](https://github.com/thu-info-community/thu-info-app/blob/HEAD/packages/thu-info-lib/src/lib/library.ts)。THUlink 使用 macOS 钥匙串和学校自己的网页认证，不与其他客户端或浏览器共享登录信息。

## 详情与附件

网络学堂的正文图片由 `Sources/images.js` 在学堂页面内按需提取。已知有图片的公告会并行读取课程公告原文和附件目录，按课程、公告 ID 获取对应图片。没有独立附件栏或正文的旧记录也会回查课程公告列表。图文按原顺序返回，图片限内嵌或学堂同源的 PNG、JPEG、GIF、WebP。由 ImageIO 核对图片格式和像素大小，单图最大 8 MiB，每篇最多 24 张、合计 12 MiB。学校 HTML、图片及其来源地址不写入课程缓存。

进入通知中心或作业列表时，可在后台准备一个学堂首页，供接下来的详情读取复用，空闲 3 分钟后释放。此步骤不打开任何具体公告。`Web/pictures.js` 负责原位展示和放大预览，按最近使用顺序在内存中保留最多 12 条图文，编码内容预算 32 MiB。读取时核对学期、学生姓名、课程、记录和正文版本等信息。超过 5 分钟先展示可用副本并后台更新，超过 6 小时不再复用。退出登录会清空图文缓存。

网络学堂的作业、课程公告和 INFO 通知共用 `Sources/attachments.js`。预览页嵌套的下载地址在学校页面内解析，校验来源、所属课程与文件标识。用户点击下载时再次检查当前列表，只在文件名、标识和分类都匹配时交给 WebKit。附件缓存仅含名称、分类、大小、标识和读取时间。

当学校用 HTTP 200 返回登录页时，附件页会通过已有的同步流程恢复对应来源，成功后重读当前记录。网络故障、权限不足和格式变化保留旧缓存，不触发密码重试。已退出的来源不会自动重连。

## 课表和考场

空闲教室使用独立的只读查询。进入教学分类或指向教室卡片时，已连接门户且允许定时同步的客户端可以准备当周表格。查询页会接手正在执行的请求。预读取不发起登录或同步，遇到验证时终止。WebKit 在对应文档准备好后读取门户入口和教室表，同一文档的加载完成回调不会重复查询。用户手动刷新会重新向校方查询。

教室数据由 Web/classroom-weeks.js 保留在内存中。仅接收整周、每天六大节的教室状态，最多三周。作用范围按北京时间的自然日、身份、学期、已知姓名和访问方式区分。3 分钟后再次查看会在后台刷新，30 分钟后不再复用。退出或清空数据时立即清除，查询超时不会改写上次成功时间。

主动打开的教室查询需要门户续登时，若原有的校方页面已能确认登录成功，立即恢复该次查询。公告详情仍随原同步任务读取。只有请求编号、页面来源和当前任务一致时才接受就绪通知，门户同步完成后不会再重试同一个请求。

`Web/academic.js` 将实际教学日历、学校发布的校历和推算课程分开。学校返回的考场明细原样保留，显示、搜索和导出共用按课程与起止时间合并的场次。用户可以本机标记一个已核实的考场。公开日期补充参考[清华大学秋季学期校历](https://learning.tsinghua.edu.cn/__local/F/B0/B2/7F06C69DEF1735C1C0C295375A2_0C0D75CC_37EA1EB.pdf#page=3)与[清华大学图书馆放假通知](https://lib.tsinghua.edu.cn/info/1071/8189.htm)，只覆盖 2026 年秋季学期及其后的寒假。其他学期从学校教学日历读取。

## 构建

在装有 Xcode 和 macOS SDK 的 Mac 上运行。部署目标为 macOS 14，编译为当前 Mac 架构，生成本地签名的应用。

```sh
./build.sh
open build/THUlink.app
```

应用和侧边栏共用紫色的 `Web/tsinghua-cards.svg`。构建脚本运行 `Sources/Icon.swift` 渲染 16 至 1024 像素的图标，并用 `iconutil` 打包为 `Icon.icns`。菜单栏单独使用 21 点的白色双卡片 `Web/status-cards.svg`，字母 T 和卡片间隙均为透明镂空。

运行时，`configureDockIcon()` 将同一个透明 SVG 放入 Dock 的自定义视图，保留双卡片轮廓。完全退出后，访达和固定在 Dock 的图标由 macOS 渲染，可能带有系统底板。界面测试会检查运行时图标的透明区域，并输出 `check/dock.png`。

## 验证

Node.js 测试建议使用 22 或更高版本。测试数据为合成数据，覆盖列表读取、旧缓存、部分失败、课堂活动、课件目录补读、可选座位、附件与作业提交前复核。所有测试请求都由本地模拟对象响应。

```sh
node --test Tests/*.test.js
mkdir -p check
DEBUG=1 ./build.sh
CHECK_DIR="$PWD/check" build/THUlink.app/Contents/MacOS/THUlink --check
build/THUlink.app/Contents/MacOS/THUlink --check --file-check
```

调试版使用独立的 WebKit 存储和临时目录，界面测试会将各阶段截图写入 check。文件测试通过本地构造的页面及模拟响应验证提交、选座、研读间、取消、过期登录、文件变化与主窗口恢复。下载及替换的目标为临时样例文件。没有真实写入学校系统。

以下为可选联网检查，使用独立的未登录环境。新增的 `--library-check` 依次测量余座首页、楼层、分区与座号，并验证近期重复选择不会再次访问网络，手动刷新会重新请求。旧版 WebKit 的同类测试保留为 `--campus-check` 以便比较。登录检查停在统一认证页，不填写密码。余座等实时结果取决于校网连通性、图书馆开放时段和学校维护安排。

```sh
build/THUlink.app/Contents/MacOS/THUlink --check --login-check
build/THUlink.app/Contents/MacOS/THUlink --check --library-login-check
build/THUlink.app/Contents/MacOS/THUlink --check --refresh-check
build/THUlink.app/Contents/MacOS/THUlink --check --library-check
build/THUlink.app/Contents/MacOS/THUlink --check --campus-check
build/THUlink.app/Contents/MacOS/THUlink --check --service-check
```

地图的可选联网检查从北馆二层选择两个公开分区，对照坐标和列表，检查缩放、缓存、分区切换和座号核对。使用临时数据，界面测试屏蔽提交和预约命令。默认读取明天的开放场次，营业时可加 `--map-today` 查看当天状态。

```sh
CHECK_DIR="$PWD/check" build/THUlink.app/Contents/MacOS/THUlink --check --map-check
```

原生登录面板测试只使用合成输入，分别在常规和最小窗口下检查浅、深色布局、可用输入宽度、焦点顺序、保存和取消。截图只包含空白表单。此测试不访问钥匙串或学校。

```sh
CHECK_DIR="$PWD/check" build/THUlink.app/Contents/MacOS/THUlink --check --login-layout-check
```

可选的本机钥匙串测试使用独立的随机标识和随机测试数据，验证新增、读取、提交保护、重启、跨来源隔离、密码拒绝、更新和删除。测试使用本机登录钥匙串，不连接学校。登录检查只验证空表单，从不将测试密码发送给学校。

```sh
build/THUlink.app/Contents/MacOS/THUlink --check --keychain-check
```

本地测试可用 `build/THUlink.app/Contents/MacOS/THUlink --check --calendar-check` 在隔离的 WebKit 中装载合成课表，检查学生日历地址、兼容设置、月历读取和导入回调。

## 应用结构

- `Sources/main.swift` 负责主窗口、菜单、文件、导入导出和消息传递，只有本地界面注册原生消息接口。
- `Sources/Portal.swift` 将校方页面与本地界面分开，校验顶层 HTTPS 域名和数据来源。课程、作业、信息门户和座位系统的读取均在对应校方页面内执行。
- `Sources/Sync.swift` 与 `Web/sync.js` 管理五个可独立连接的来源、专用 WebKit 存储、菜单栏、定时器、串行刷新及登录过期后的恢复。已开启续登时，定时检查会包括已过期的学校来源，暂停密码提交时仍可使用学校现有登录。已退出、未连接的来源和临时模式不参与密码续登。旧版已经连接的图书馆需从统一入口明确连接后才会启用续登。仅在同步已有来源时允许续登，不触发作业提交、下载或预约。
- `Sources/LoginSheet.swift` 负责独立的原生续登面板。账号、密码框均由面板左右边距决定宽度。`Sources/SchoolLogin.swift` 管理 [macOS 登录钥匙串](https://developer.apple.com/documentation/technotes/tn3137-on-mac-keychains)。默认关闭。账号和密码都作为受保护的条目内容保存，偏好只记录随机标识和开关状态。THUlink 本地签名可能随更新改变，macOS 可能要求对新版本重新授权或重新保存。
- `Sources/PortalLogin.swift` 在已连接的网络学堂、信息门户、教学日历和统一接入的图书馆来源刷新时，复用校方统一登录。座位使用馆方 CAS 入口，研读间使用馆方统一认证流程。仅允许目标学校服务的跳转链和指定的 HTTPS 统一认证顶层表单。在隔离脚本环境中先检查登录表单，账号栏须为空或与已保存账号完全一致，按需通过参数传入凭据，并再次检查后使用校方页面自带的登录按钮。学校表单将接触输入的凭据。登录过程不添加浏览器信任、不填写验证码或处理用户授权。仅在即将提交时记录待确认状态，重启后不会盲目再提交。返回已登录界面或确认读取到该来源数据后恢复。信息门户及网络学堂的登录判定与后续批量请求分开。检测到明确的密码拒绝时需要用户更新。对额外验证，THUlink 最多保留原页面 5 分钟，供用户主动继续。仅持久化原因枚举与来源，不记录认证页的具体内容。
- `Sources/learn-calendar.js` 仅在学堂学生日历页使用 [FullCalendar 的 clientEvents](https://legacy.fullcalendar.io/v3/clientEvents) 和月份切换方法。页面环境只返回限定的日程字段，隔离读取器校验范围、起止时间和重复项，空月份保留现有数据。网络学堂、信息门户和教学日历入口采用相同的桌面 WebKit 兼容设置。旧的教务和 WebVPN 读取方式保留。
- `Sources/reader.js` 在隔离的脚本环境中发起同源读取，返回指定字段。学校文本按纯文本呈现。课件只记录元数据。公共座位查询使用临时存储，具体座号仅在选择分区后读取，不收集占座人信息。
- `Sources/PublicLibrary.swift` 用独立的 URLSession 连接公开余座服务，不携带登录数据。只解析首页所需的数字，楼层与座号直接查询公开接口。`Web/library-floors.json` 来自六馆公开楼层目录，仅含名称与编号，按需在后台更新。分区余量、座号分别在内存中复用 30 秒、15 秒。手动刷新重新查询，提交前重新核对实时数据。
- `Web/room-times.js` 在同一北京时间轴合并重叠的占用时段，计算可选的最早开始时间。`Web/direct.js` 按场馆类型与日期短暂保留匿名时段。查询可复用同一网站存储内的研读间页面，闲置 60 秒或退出流程后释放。预约、取消和个人记录独立加载，均不复用之前的核对结果。
- `Sources/PublicLibrary.swift` 只向图书馆地址请求已验证分区的公开底图。通过图像类型和尺寸检查后在内存中缓存至多六张，单张有效期 30 分钟。地图与当日时段、余座请求并行。只传递对应座号的百分比坐标、简化状态和可选项标识。`Web/seat-map.js` 通过分区、日期和请求标识匹配当前画面，不显示过期请求。选座使用已有的复核和确认流程。
- `Sources/Services.swift` 管理固定服务入口和场馆。`Web/desk.js` 处理校历、课程、选课时间、门户和服务详情。`Sources/Hall.swift` 在用户打开查询时创建隔离的学校页面，按服务和请求编号匹配响应。在校方页面打开问卷或登录时沿用同一窗口。所有学校顶层跳转限于清华 HTTPS 地址，不调用系统浏览器。
- `Sources/hall-reader.js` 在 WebKit 隔离环境中读取本科生或研究生成绩、评教列表、教室状态、体测、发票列表和[教务处办事指南](https://www.tsinghua.edu.cn/jwc/dfasdf/ywbl.htm)。服务字段和教室状态参照 [THU Info 的教务模块](https://github.com/thu-info-community/thu-info-app/blob/master/packages/thu-info-lib/src/lib/basics.ts)，选课时间参照[选课模块](https://github.com/thu-info-community/thu-info-app/blob/master/packages/thu-info-lib/src/lib/cr.ts)。查询只用当前服务的同源页面，不把表单、页面 HTML 或带参数的跳转地址交给本地界面。成绩、体测和票据数据只供当前详情展示，不进入同步计划。
- `Web/direct.js` 管理 THUlink 内的选择、编辑、复核和回执。每个确认命令有独立标识。只读查询可取消，已发送的操作等待明确回执，断网不重发。
- `Sources/Direct.swift` 使用应用专用网站存储创建无窗口、无原生消息接口的临时 WebKit 视图。`Sources/direct.js` 在校方同源环境中读取最新状态。提交作业和单人研读间预约使用对应的学堂及研读间接口，座位预约和取消通过后台的校方控件完成。座号、区域、场次或订单信息无法匹配时停止。手动认证和其他官网服务在主窗口内显示。
- `Sources/Study.swift`、`Submission.swift`、`actions.js` 负责用户主动选择的操作。快捷提交要求指定的校方表单、用户二次确认和最新未交状态一致。只尝试一次。对未知结果保留不确定状态，要求在官网核实。编辑框内容和选择的文件路径不写入课程缓存。
- `Sources/Attachments.swift` 校验记录来源、标识和下载选择。`Sources/attachments.js` 在学校页面中读取作业、公告和信息门户通知，使用惰性 HTML 模板提取附件，向本地界面只发送文件标识、名称、分类与大小。下载时重新获取列表并核对选择，临时链接只在学校页面内使用。`Web/attachments.js` 负责列表、刷新、登录提示和取消过期请求。
- `Sources/Transfer.swift` 为校方表单提供 macOS 文件选择器。WKDownload 使用原生保存窗口、临时文件、取消处理与同名替换检查，不自动打开下载内容。
- `Web/school-text.js` 将学校的原始或转义富文本转成纯文本，保留段落、换行和列表。构建时会将同一份代码放在读取器和操作脚本开头，校方窗口和离线缓存使用同一个转换规则。旧缓存按 `schoolTextVersion` 迁移，界面在渲染时继续转义全部文本。
- `Web/model.js` 保留版本 1 的数据格式，补齐旧版没有的字段。按来源、学期、课程和栏目合并，失败时保留同学期对应的已知内容。以北京时间生成课表。日历导入导出见 `Web/calendar.js`。
- `Web/app.js`、`tools.js`、`style.css` 和 `campus.css` 提供本地界面、服务目录、搜索与示例内容。正式包不包含测试脚本。
- `Web/campus-clock.js` 和 `campus-clock.css` 使用 `index.html` 中的二校门 SVG 模板。首页复用同一幅插图，按北京时间整秒更新七段数字。日月共用一条弧线，在 06:00 和 18:00 交接。计时器随页面切换和窗口可见性启停，遵循系统的减弱动态效果设置。

## 参考与边界

对照公开项目的功能、网站路径与数据格式独立实现。未打包这些项目的客户端、依赖或徽标。

- [THU Info](https://github.com/thu-info-community/thu-info-app) 的 [服务和教务信息](https://github.com/thu-info-community/thu-info-app/blob/master/packages/thu-info-lib/src/lib/basics.ts)、[图书馆](https://github.com/thu-info-community/thu-info-app/blob/master/packages/thu-info-lib/src/lib/library.ts)、[通知](https://github.com/thu-info-community/thu-info-app/blob/master/packages/thu-info-lib/src/lib/news.ts) 与 [教学日历](https://github.com/thu-info-community/thu-info-app/blob/master/packages/thu-info-lib/src/lib/schedule.ts)
- [learnX](https://github.com/robertying/learnX) 与 [thu-learn-lib](https://github.com/robertying/thu-learn-lib) 的网络学堂课程、[作业](https://github.com/robertying/thu-learn-lib/blob/HEAD/src/homework.ts)、[公告](https://github.com/robertying/thu-learn-lib/blob/HEAD/src/notices.ts)、[附件](https://github.com/robertying/thu-learn-lib/blob/HEAD/src/attachments.ts)、问卷与讨论数据格式
- [图书馆座位系统](https://seat.lib.tsinghua.edu.cn/home/web/f_second)、[研读间预约](https://cab.lib.tsinghua.edu.cn/#/ic/home)、[学生校园资源](https://student.tsinghua.edu.cn/post/sites-resources)、[学校校历](https://www.tsinghua.edu.cn/zjqh/syxx/qhxl.htm)

这些入口由学校维护，可能随时更改。若页面更新，请先构造不含身份信息的合成响应并完善测试，再以自己有权限的账号核对。请勿提交个人数据、会话内容、屏幕截图或任何登录凭据。
