# Tylina 产品与界面设计

本文档定义 Tylina 的产品气质和可观察体验。它回答“用户应该感受到什么”，不固定未经验证的像素、组件 API 或实现协议。

## 产品目标

Tylina 是 Typora-like 的 Typst 桌面编辑器。用户主要面对排版后的文档，像使用普通写作工具一样点击、输入、选择、删除和局部编辑；需要理解或修改复杂源码时，再自然进入 Split 或 source lens。

产品首先服务长期写作，而不是展示 Typst 功能。它应当:

- document-first，而不是 IDE-first；
- local-first，真实文件、草稿和资源都可理解、可恢复；
- source-backed，不维护第二份富文本模型；
- 安静、精确、可信，避免用视觉热闹掩盖编辑能力缺口；
- 对中文、英文、数学、代码和复杂 Typst 包保持同一套交互语言。

## 设计气质

Tylina 的视觉关键词是克制、清晰、轻、原生感和内容优先。

- 大面积留白属于文档，而不是营销 hero 或装饰背景。
- 控件只在需要时出现；静默写作时，页面、文字和 caret 是主要视觉信号。
- 色彩用于状态和层级，不用于装饰。默认界面以中性灰、黑白和少量冷色强调构成，避免单一蓝紫、暖棕或渐变主导。
- 边框、阴影和圆角都要轻。不要把每个区域做成 card，也不要 card 套 card。
- 使用现有图标库，优先 `@tabler/icons-react`；不手画常见图标，不用带文字的圆角块替代熟悉符号。
- 动效表达状态变化，例如 chrome 淡入、caret 闪烁、lens 出现和 selection 迁移。动效短而自然，不能拖慢操作或让布局漂移。
- File、Workspace 或已持久化 Draft 被终端、Codex 等外部工具改写时，
  Document 默认用「自适应打字」说明变化：
  删除节点从文档后方向前退出；
  provider 确认的文本节点按 Unicode 字素逐步加入，
  并根据真实 compile 与 SVG 呈现耗时自动放大批次。
  代码节点、超大修改或无法稳定编译的中间态自动退回整节点，
  当前范围分别使用克制的红色与绿色反馈。
  新一帧的真实页面与 range mapping 尚未稳定时继续保留上一帧反馈，
  映射完成后一次替换，不能先清空再补回而产生闪烁；
  空映射或查询超时不清除上一帧的框，新框就绪时直接更新几何与颜色，
  不重播从透明开始的淡入，也不因 frame key 或范围尺寸改变而重建同一页的反馈元素。
  同一 provider 节点的打字 checkpoint 使用 100ms 宽高过渡，框始终可见；
  更换节点、页面或编辑 session 时立即切换，不在无关范围之间移动，系统减少动态效果时关闭过渡。
  只有范围完全离开视口时才做最小量滚动，
  只要仍有部分可见就保持用户当前视口。
  普通 Document 的外部修改由实际 range feedback 管理滚动，
  不能同时触发 filmstrip 的整页居中；Slides Mode 才跟随外部修改切换物理页。
  用户显式点击缩略图仍可在连续 Document 中定位整页。
  外部工具随后写入 PDF、图片等资源时，正文未改变的已规划动画继续完成；
  新资源通过独立 canonical transaction 立即保存，动画帧使用当前资源编译。
  语义规划失败或超时必须退出预览并呈现最终正文，不能停留在准备状态阻止继续编辑。
  单次动画从规划开始最多保留 10 秒，清理独立于编译回执；资源刷新不能延长这个期限。
  后台计时器被暂停时，返回页面或重新获得焦点后核对真实截止时间并清理。
  用户编辑、历史或导航移除预览时，高亮框与自动滚动目标同步消失；
  前一次编辑迟到的 mapping 回调不能取消当前动画的结束计时。
  过渡期间页面顶部只显示一个轻量阶段与进度提示，
  编辑 surface 暂时锁定，但 workspace terminal 保持可用。
  provider 识别到的修改量把一次更新的视觉预算映射到 3–6 秒；
  单帧真实编译较慢时允许超过视觉预算，但到达 10 秒上限后直接显示最终正文，
  也不能阻塞 canonical source 或输入队列。
  「显示 → 外部编辑动画」提供「自适应打字」「按节点」「关闭」；
  系统请求减少动态效果时也直接显示最终文档。
  Tylina 失去窗口焦点时仍须接收并呈现 watcher 刷新，
  不能等待鼠标移动、点击或窗口重新获得焦点。
  AI 工具以「删除后重建」或原子替换方式改写当前主文件时，
  短暂缺失期间保留当前文档与最后成功预览；
  文件重建后自动接续同一次外部刷新，不报错、清空或要求用户重新打开。
  缺失状态内部立即暂停原路径自动保存，但约 500ms 内不显示提示，
  避免正常 unlink/create 替换闪出错误；
  超过该间隔仍未重建时显示轻量「文件已删除」提示，
  Document、Source 和 terminal 保持可用。
  用户继续编辑时，Version History 加快记录当前 canonical text，
  但历史不是第二份文档，也不会自动重建原文件。
  `Cmd/Ctrl+S` 才以不覆盖方式显式恢复同一路径；
  原文件已经重现时进入外部修改冲突；用户显式选择外部版本、当前修改或 Save As。
  选择当前修改才覆盖外部版本，选择前两份内容都必须保留。
  父目录已删除时只提供 Save As。
- 紧凑区域使用紧凑字号。大标题只属于真实文档内容，不属于侧栏、弹层或工具面板。应用 chrome、侧栏、弹层、工具条和表单统一使用全局 UI 非衬线字体；
  Typst 页面字体只由 canonical document 决定，Document overlay 不能意外继承页面的衬线字体。
- Light、Dark 与跟随系统是同一套语义色彩系统；切换时 Source、Lens、弹层和原生窗口控件同步变化并记忆偏好。暗色界面只改变编辑器外壳，不改写 Typst 页面本身定义的纸张和内容颜色。

审美判断不是“让界面更漂亮”的后置工作。它要帮助用户分辨当前可编辑位置、选中范围、临时源码、错误和真实文档，降低认知负担。

引擎操作含排队超过 1000ms 时，右下角显示紧凑的旋转图标、任务说明与取消按钮。
提示不占文档布局空间、不抢编辑焦点、不覆盖整个工作区；快速完成的请求不闪现提示。
多个独立引擎可分别显示慢任务，取消只影响对应引擎及其等待请求。
点击取消保留正文、Undo 与最后成功预览；后续编辑可以继续启动引擎。
提示跟随语言、明暗主题与减少动态效果偏好；键盘操作取消后恢复进入提示前的焦点。
文案区分排版、定位、选区、补全等实际任务；Web 依引擎回报显示等待、启动、字体或包加载阶段。
依赖计数只表示当前已发现批次的完成项，不显示推测的总百分比。

初次使用提示提供工作区侧栏、模板库和 AI 助手的真实入口。
提示不抢输入焦点，不阻挡文档、菜单或侧边栏；用户可以直接写作。
提示直接复用 Slides Mode 的浮层组件、图标、文案和按钮布局，固定在视口顶部，不占文档布局空间。
显示或关闭提示不得改变文档的位置、尺寸或缩放；同时出现的提示在浮层内排列，不相互覆盖。
外部编辑进度使用同一浮层排列在引导与 Slides 提示下方；编辑区的交互锁独立保留。
只有用户主动点击「知道了」才持久化确认；
打开工作区、打开模板、打开 AI、编辑、切换工作区或刷新都不能自动确认。
提示在 20 秒后自动收起；鼠标停留或键盘焦点在提示内时暂停，离开后重新计时。
自动收起不持久化确认，也不移动文档或抢走焦点；未确认时下次打开仍会提示。
提示在 Web 和 Electron 共用，未确认时后续打开继续显示，布局适配窄屏与暗色模式。

界面语言支持 English、简体中文与跟随系统。偏好由应用持久化，原生菜单和 Renderer 的一级、次级界面同步切换；语言变化不重建 workspace、编辑状态、history 或编译会话。
Typst source、用户文件名、package 内容、格式与上游工具名称、package 元数据和编译诊断保持其原文，不作为 UI 文案翻译。

macOS 使用系统全局应用菜单与 `Cmd` 快捷键。
Windows 和 Linux 使用常驻 Electron 应用菜单栏，并保留平台快捷键与 `Alt+字母` 助记键。
Web 延续同一白色外壳与语义暗色模式，用单行紧凑顶栏集中 File、Edit、Format、Insert、
Templates、Tools、Display、Help 菜单和当前文档名。
Web 设置位于 File 菜单底部的独立分组，并保留右上角齿轮和 `Cmd/Ctrl+,`；Tools 不重复放置设置。
Agent 菜单入口使用与顶栏一致的星光图标，菜单收为窄屏入口时仍保留图标、快捷键和功能。
桌面二级菜单在父菜单旁展开，靠近视口边缘时向左避让；鼠标悬停与方向键均可展开。
窄屏以一个主菜单入口保留全部分组，子菜单在同一面板内前进和返回，不向视口外展开。
手机顶栏保留 Agent、侧栏及更多入口；Split、Slides、Presenter、History、导出与设置共用原菜单命令。
触屏窄窗口的 Agent 使用底部面板，工作区侧栏使用覆盖式抽屉，不挤占文档宽度或重建编辑状态。
抽屉提供常驻关闭按钮、背景点击与 Escape，返回原入口；选择工作区或主文件后收起。
单击文件打开 Source 时保留抽屉，使同一行的双击仍能设置主文件；不通过延时猜测点击意图。
Agent 连接配置与会话设置适配可视视口，缩短视口后仍可滚动操作，关闭 Agent 时清理所属设置弹层。
触屏设置窗口不继承桌面最小高度；横屏或短视口中，标题、关闭入口和可滚动表单都留在视口内。
连接操作、会话设置入口与关闭按钮提供至少 36px 的触摸高度，设置搜索与模型输入使用 16px 字号。
模型与 effort 选择在窄屏使用完整行宽，输入控件避免触发移动浏览器的小字号自动缩放。
Web 顶栏右侧的下载菜单紧邻 Settings 左侧，直接导出 PDF、下载包含源码与资源的工作区 ZIP，
或打开已有导出工具选择格式、页面与预览；与 File 菜单使用相同命令和焦点边界。
最近一次成功编译的每一页都为横向页面时，下载菜单与 File 菜单额外提供 `Export as PPTX`，
直接走 Editable PPTX；竖向、正方形、空白或混合方向文档不显示该快捷入口。
文献侧栏右上角提供 Citation Manager，并在 bibliography 与 labels 视图间切换、记住偏好。
Manager、视图切换与关闭工具视图的按钮始终可见；
底部保留 Outline、文献、Nodes、Git 四项带文字入口。
从链接打开工作区时，平台选择与 GitLab 实例站点保持明确；粘贴完整地址时可自动填写该站点。
Electron 的文件菜单和工作区列表提供相同入口；选择本地保存位置后克隆完整仓库。
弹窗按宿主说明保存位置、Git 能力与认证方式，不将浏览器的按需下载选项显示在桌面端。
分支与主文件放在可展开的次级选项中，默认只显示完成打开所需的输入。
GitLab 与 GitHub 共用版本界面；操作按当前工作区能力出现，不能显示会连接到另一平台的账户入口。
Workspaces、Files 与各工具侧栏使用同一语义背景色；Workspaces 入口用文件夹集合图标。
Workspaces 在同一侧栏内提供一级、可折叠分组；草稿、独立文件与工作区都可移动到任一组。
未创建分组时，条目在「未分组」内按时间排列；条目较多且跨日期时，才显示时间分段。
创建分组后以分组为主，日期留在条目摘要里；未归类条目进入「未分组」。
分组不对应磁盘文件夹，不移动源码，也不改变草稿、main file 或工作区的打开方式。
新建分组复用加号菜单，条目和分组的更多操作按需展开；移动同时支持拖放与键盘可达的选择器。
搜索临时展开匹配分组，不改变原来的折叠偏好。分组标题不显示数量，移除菜单项使用危险操作颜色。
移除分组默认只清除归类；确认框可显式勾选「删除分组内所有内容」，确认按钮同步说明删除范围。
「未分组」提供同样的清空内容确认入口。删除作用于整个分组，不受搜索或折叠状态限制。
浏览器删除本地副本，Electron 将文件、目录或草稿移至废纸篓，不操作远程仓库。
删除失败保留分组与尚未删除的条目并允许重试；默认移除和取消不删除内容。
草稿摘要展示内容与日期，不把内部存储路径放进列表；完整路径仍可按需查看。
菜单支持方向键、Home/End、输入首字母和 Escape；关闭后恢复触发点，
编辑动作先恢复原编辑面及选区。菜单属于 Lens 的焦点范围，不能使草稿提前提交。
弹窗期间窗口宽度改变、原菜单入口被收起时，关闭后聚焦当前可见的主菜单入口。
外观、语言、Enter 行为等菜单勾选来自编辑器同步的当前偏好，重载后保持一致。
普通自动保存保持静默，不显示 Saved、Unsaved 或随输入变化的常驻文字；保存失败才显示可操作提示。
文件树的新建、重命名、移动、删除与导入失败时，在侧栏显示紧凑、可关闭的错误说明。
提示不抢焦点，显示实际原因，不展示 Electron 内部通道名称；失败后仍可继续操作。
切换工作区清除旧提示，旧工作区迟到的失败不得覆盖当前工作区的提示。
DSH 外层标题只保留文字品牌链接和会话身份，文档工具栏显示编辑器图标，避免相邻两层重复品牌图标。
正常切换会话、收起目录或销毁旧视图引起的取消不显示错误条；当前视图的真实读写失败仍需提示。
首次无法访问浏览器工作区存储时，以跟随语言和主题的简洁恢复页解释问题，
重试按钮可通过键盘操作；不自动删除网站数据，也不把空白编辑器当作已恢复的会话。
版本历史的刷新入口位于标题栏关闭按钮旁；读取失败不显示「尚无版本」，
存储恢复后可在同一窗口重试，错误提示说明下一步操作。

宿主顶栏拥有导航时，Document 左上角保留按 pointer 靠近或键盘聚焦显现的侧栏开关。
其位置相对可用 Document 区域，不覆盖已展开的侧栏或 Source；文档缩放后的复位入口仍属于 Document。
顶栏 Agent 位于 Slides 左侧，按真实侧栏状态高亮，再次点击收起并恢复焦点。
外部宿主拥有 Agent 时保留其导航入口，不把无法获知的宿主面板状态显示为本地开关状态。
Slides Mode 与 Version History 同时保留菜单入口，窄窗口收起快捷图标也不能使功能消失。
Web 的 History 明确区分浏览器持久版本与 embedding 当前会话版本；
窄窗口把版本和文件导航收为横向列表，差异对照占满可用宽度。
打开、关闭与查看历史不修改正文；恢复前先保留当前版本，并支持一次 Undo 撤销恢复。
Git 提交说明默认单行高度，长文本或换行时自动增高，到达上限后在输入框内滚动；
不显示手工拖高的控件，清空或提交后收回单行。
没有文件的暂存或改动分组不占用侧栏空间；提交作者保留为按需打开的图标入口。
窄窗口收起品牌文字，保持顶栏高度稳定，菜单与工具弹窗不能横向溢出。

## 全局设置

全局 Settings 是独立 modal，不占用 Document、Terminal 或 Agent dock。
macOS 从 `Tylina → 设置…` 打开，Windows/Linux 从 `文件 → 设置…` 打开，
统一使用 `Cmd/Ctrl+,`。
打开后搜索框立即获得焦点；设置按通用、编辑与输入、预览与渲染、文件与历史、
终端、Agent 与 AI、MCP 与 Skills、高级分类。
搜索跨分类匹配本地化名称与说明，Escape 先清空搜索，再关闭 modal。

已实现的全局偏好在原处立即生效并自动保存，包括界面外观、语言、
Document 回车行为、块控件、平滑光标、Preamble 自动进入、
空白提示、公式转换和外部编辑动画。
源码字体族与字号统一作用于 Source、Lens、Preamble 和合并编辑器；
通用设置的界面文字比例统一作用于菜单、侧栏、弹窗、源码、Agent 和终端，并自动保存。
源码与 Agent 的独立字号是基础值，实际显示叠加界面文字比例；控件保留原有文字层级。
界面文字比例不改变 Typst 文档排版、预览倍率或浏览器缩放，也不缩放页面坐标系统。
高级设置提供默认关闭的 HTML 与无障碍扩展实验性编译功能，
切换后重新编译当前源码，并保留编辑历史和最后成功预览。
Agent 与 AI 分类显示 main 提供的真实可用 Agent catalog，
区分随应用内置、本机发现与用户配置的连接，并允许刷新和显式选择新会话使用的默认 Agent。
新会话的 Agent 选择器在候选列表底部提供“添加或管理 ACP Agent”；
该入口关闭选择器并直接打开 Settings 的 Agent 与 AI 分类，不能要求用户再寻找第二个入口。
用户配置的 ACP 连接使用名称、可执行文件和逐项参数；
Tylina 直接启动可执行文件，不经过 shell。
找不到可执行文件的配置仍保留在 Settings 中供编辑，
但不进入新会话选择器，也不能成为生效的默认项。
“测试连接”只完成真实 ACP initialize 握手并立即关闭，不建立 session，也不发送 prompt。
发现只检查受支持的本机 launch command，不启动进程；
添加、编辑、移除连接或修改默认项，都不重连、迁移或关闭已有会话。
MCP 与 Skills 分类固定显示始终启用的 Tylina 文档工具，
并允许用户用名称、可执行文件、逐项参数和启用状态管理额外的本地 stdio MCP 服务器。
找不到可执行文件的服务器仍保留供编辑，但不会进入 Agent 会话。
“测试连接”只完成真实 MCP initialize 和 tools/list，随后立即关闭；
它不调用工具、不发送文档内容，也不改变启用状态。
配置变化只用于之后新建、恢复或重连的会话；
运行中的会话继续使用创建时的不可变工具快照。
内置 Skills 在同一分类中说明可用任务和入口，
不显示不会影响真实运行行为的假开关。
已安装 Skills 使用相邻的独立设置项，并能由设置搜索直接找到；
安装和更新先进入内容审查，
显示用户／workspace 范围、压缩包文件名、文件清单和 `SKILL.md`，
不把文件名伪装成来源认证，也不把内部摘要或虚构权限拆成装饰性 card。
撤销信任立即停用；再次信任先重新打开当前内容审查。
Skill 设置不收集 credential 或 secret，需要凭据的 provider 继续使用 Agent／MCP 配置。
启停、撤销信任和移除立即影响下一次 Skill 发现与资源读取，
不重启或迁移运行中的 Agent session。
设置变化不能重建 workspace、编辑状态、history、Terminal、Agent 或编译会话。
Agent 会话设置根据侧栏的实际宽度调整布局；窄侧栏把名称、说明与选择器上下排列，
保持模型和推理强度的名称完整可读。Web 与 Electron 使用同一布局和关闭后焦点恢复规则。
尚未具备稳定配置能力的分类只提供克制的现状说明，
不能显示不会生效的开关、连接或实验项。
窄窗口把分类导航收敛为横向列表，内容仍保持可滚动、可键盘到达且不产生整页溢出。

### 应用更新

应用启动后可以在后台做一次有界的 stable 更新检查。
失败、超时、没有更新或版本已被用户跳过时保持静默；
只有发现更高版本时才显示不抢焦点的通知，并展示官网维护的短更新摘要。
用户可以打开更新内容、前往官网下载，或跳过当前精确版本；
更高版本到来后仍应重新提醒。

“关于 Tylina”始终提供手动检查入口，并明确显示最新、可更新或检查失败状态。
当前更新协议只打开固定官网与官方 release notes，不下载或执行远程二进制。
未来自动安装必须使用新的签名 artifact 协议和显式确认，
不能扩展当前 link-only manifest 的权限。

## 产品表面

用户层面只有两个主要视图:

- Document: 默认写作面，只显示排版文档和极少量 chrome。
- Split: 左侧 Monaco Source，右侧与 Document 完全相同的文档面。

Source 不是单独的产品模式。源码编辑是 Split 左侧、source lens、文件开头的 Preamble Area 等
明确 editing surface。这样既保留自由源码编辑，也避免把用户从文档直接抛进纯 IDE 页面。

Document-only 与 Split 右侧必须共享同一套点击、输入、IME、方向键、selection、lens、错误和滚动行为。Split 只增加 Source 面板，不产生第二套 Document 实现。

## 自然可达性

每个编辑动作按以下顺序选择最自然的入口:

1. 能在 Document 直接完成，就显示 caret 并直接编辑。
2. 目标是一个可见结构，就显示明确 selection；
   Enter 或对 provider-confirmed 非文本结构双击，都通过同一个 activation 打开 source lens。
   对已有 source-backed selection 再双击时，同样用该 exact selection 打开 Lens。
   普通未选文本的第一次双击仍只选择单词，不把正文强制升级为外层结构。
3. 目标是不可见源码，就打开局部 Lens；只有完整落在文件开头连续 prefix 内的 Lens edit entry
   改由 Preamble Area 持有。普通 pointer 单击或方向键导航请求进入 leading prefix 时，
   先保留当前 Document selection，并用 non-modal 提示询问是否打开 Preamble；
   提示不能夺取键盘焦点。用户确认提示、在已有 Preamble-owned range 上按 Enter 或直接输入、
   或使用显式入口时，才把 editing ownership 交给 Preamble。
   “自动进入 Preamble”偏好默认关闭；用户显式开启后，
   provider-owned 自动定位可以跳过提示，
   但不能改变 target ownership、正文边界或触发输入的分流规则。
   方向键导航提示出现后继续输入，应取消该导航请求并在原 Document selection 编辑；
   不能把输入当成确认提示。
   Preamble 内仍可映射的 text caret 和 structure selection 保持正常 Document 交互，
   structure selection 仅在 Enter 进入源码编辑时切换到 Preamble。
4. 范围太长、跨文件或需要自由源码操作时，进入 Split 并定位到对应 source range。

Preamble Area 面向中文用户称为“前导源码区”；
显式入口位于“显示 → 显示/隐藏前导源码区”，
快捷键为 `Cmd/Ctrl+P`。若非空文档第一行从 offset 0 就是 visual/coarse content，显式入口或
第一行 Up 经用户确认后，只在本次 Preamble local draft 中加入临时 leading line；
未输入就退出时 canonical source 和 history 始终不变。
编辑期间持续编译完整 draft 并保留最近成功版本；
正常离开只把最近成功版本
作为一次 canonical transaction，当前失败版本自动丢弃，Escape 丢弃整个会话。
不能凭“源码以空行开头”删除用户原本存在的空行，也不显示无法稳定编辑的零宽浮层。

文件还没有 Preamble 内容，或折叠 caret 精确位于 `prefix.end` 的正文边界时，
新的触发输入属于 Document；`#`、`$`、`@` 分别打开对应的局部 Lens，
数学触发保留成对 marker 与中间 caret。
只有折叠 caret 严格位于已有 leading prefix 内部时，触发输入才进入 Preamble local draft。
该分流只依据 provider prefix 与 source range，不为单个字符建立 UI 特判。

不能可靠完成时，应保留反馈并明确限制，不用假 caret、假 selection、常驻按钮或自动切模式伪装成可用。

应用菜单和 Quick Insert 中的写作结构使用 Typst 官方概念与名称，
例如 Heading、Bullet List、Numbered List、Term List、Paragraph Break、Line Break、Page Break、
Strong Emphasis、Emphasis、Raw Text、Math、Label 与 Reference；
不使用 Markdown 或其它编辑器的近似术语替代。
Insert 命令只描述确定的 source insertion/包裹操作，并在 Document、Source、Lens 与 Preamble 上
复用同一份 exact range/replacement 计划；
它不承担需要 Typst 语义判断的 toggle、结构修复或自动改写。
「编辑 → 文档中的回车键」持久化普通 Document text caret 的 Enter 行为；
默认 Enter 原子写入两个换行以开始新段落；
Shift+Enter 写入一个 `\` 与随后换行组成的 Typst Line Break。
用户可以把 Enter 改为一个换行；
Source、Lens、Preamble 和 provider-owned progressive input 不受该偏好影响。
Document 的 `Cmd/Ctrl+Enter` 在当前行末使用同一偏好，
`Shift+Cmd/Ctrl+Enter` 在行末固定插入一个换行；
两者都作为一次 edit，并且不再承担 Page Break。
Page Break 位于新行“+”打开的 Quick Insert，
写入 `#pagebreak()` 和后续可达新行。
「插入 → 复用本文内容…」直接打开当前 active Typst 文件的复用选择器；
普通 Quick Insert 只显示一个「复用本文内容…」入口，
未进入该入口时不查询候选，也不改变原有默认选中项。
选择器在搜索框接管焦点前捕获 Document、Source、Lens 或 Preamble 的 exact insertion target。
候选由 provider 从同 revision 的真实 Typst AST 得到，
包括可见的独立函数调用，以及包含多个 positional content arguments 的可复用容器调用；
定义、规则、导入、注释和普通行内样式不作为复用候选。
选择器使用稳定的组件浏览器布局：
按 callee 归类，示例保持文档顺序，并支持搜索、键盘导航和响应式窄窗口布局。
每个示例只显示 provider 提供的参数内容摘要、原文行号和可选重复次数；
不请求渲染缩略图，也不为缺失预览保留空白区域。
相同 exact source 只显示一次并标注出现次数。
插入前 provider 重新验证 opaque item identity，并生成一次可撤销的 source command plan；
AST 确认的附着 literal label，包括示例内部 content 的 label，不随示例复制；
代码 label value 与 reference 保留，当前文档复用也不推断或新增 preamble。
当普通 Document caret 位于 provider 确认的 Paragraph Break 内部或末端时，
Backspace 原子删除该分隔起点到 caret 的范围，并由一次 Undo 恢复；
caret 后已有的文件尾换行等剩余范围继续保留。
普通单换行和其它字符仍按原删除语义处理。

「编辑 → 查找」在 Document surface 打开紧凑的页内查找条，支持大小写开关、Enter/Shift+Enter、`Cmd/Ctrl+G` 与循环的上一个/下一个。
候选从当前 Document interaction policy 允许的 canonical text 得到，只有经当前 Tinymist artifact 批量映射出 rendered boxes 的候选才计数和高亮；
当前项使用更深的高亮并滚入视口。查找不改 canonical selection、source history 或文档内容，也不从 SVG text、DOM 顺序或 visible-text matching 反推 source。
Source、Lens 与 Preamble 获焦时，`Cmd/Ctrl+F` 继续使用当前 Monaco editing surface 的原生查找。

Help 菜单提供克制的内置 Typst 文档入口，包括新功能、快速开始、Typst 语法、工作区与文件、图像与资源、可视化工具和更多主题；下方单独保留产品级的鸣谢、更新日志、隐私条款、网站与反馈，其中前三项同样是内置文档；
“网站”固定打开 `https://tylina.github.io/`，“反馈”固定打开 `https://github.com/tylina/tylina/issues`。文案随应用语言选择 English 或简体中文；
文档项都打开同一 locale-specific 帮助工作区，并把对应普通 `.typ` 文件设为 main 与 active source。
帮助内容本身必须是可在 Document/Split 中查看和试验的真实 Typst source，不另做 Web 帮助页或专用阅读器。
面向用户的帮助只说明功能、操作、数据去向与限制，不解释 canonical state、provider、mapping、transaction 等内部设计。鸣谢文档按主要组件逐项列出作者、用途、项目链接与许可证链接；
Tylina 本身采用 MIT 许可证开源，鸣谢应提供其源码仓库 https://github.com/tylina/tylina。许可证标识必须来自当前依赖或上游许可证，不能用笼统的“开源项目”名单替代。

“关于 Tylina”复用发行构建使用的正式应用图标，不单独绘制文字图标或保留旧品牌标记；内容包括版本、简短产品说明、版权、网站与反馈入口。

Template Gallery 把 Typst Universe、内置 Tylina Slides 与内置 Tylina Scenarios
作为三个明确 collection。内置 Slides 再按 Canvas、Plain 与 Rich 分类，
展示真实首张幻灯片，而不是通用占位图；Scenarios 提供 CV、Poster 与 Social Cover，
展示其准确用途、尺寸和入口文件，并可离线检查与物化完整模板目录。
列表预览惰性加载；离线时内置主题仍可浏览、收藏，
并可完整复制主题源码与资源到 Draft 或用户文件夹。
Web 提供完整模板 ZIP 下载；创建 Draft 前保留当前文档，取消或下载失败不切换工作区。
图库操作固定在底部，窄屏隐藏详情栏时仍可选择、收藏、下载和创建。
从收藏或最近使用打开时，准确选中并显示请求的模板；搜索为空时不暗中选择无关模板。
图库打开后聚焦搜索，Escape 关闭并恢复触发点；父组件刷新不能重新抢走正在使用的控件焦点。
图库不能在滚动时编译主题，
也不能因为远端 Universe 暂不可用而把内置 collection 一起隐藏。

「格式」是独立的顶层菜单，收纳 Strong Emphasis、Emphasis、Underline、Raw Text、
Highlight、Strikethrough、Superscript、Subscript、标题层级与 Format Document，
不在「插入」里重复行内样式。每项样式都是 provider-confirmed toggle：
第一次包裹当前 caret/selection；
完整 wrapper 或其完整 content 再触发时解包；
collapsed caret 位于同类 inline pair 的 content 末端时，再触发只把 caret 移到 wrapper 之后，
不新增 marker，也不改 source。
退出后紧接的普通文字仍显示为相邻正文；
若 Typst 会把它重新吸收到前一个结构，provider 在同一 typing history 中补入非渲染边界，
不能要求用户输入可见空格或打开源码修复。
Document、Source、Lens 与 Preamble 复用同一 source command 计划并形成一次可撤销 edit。
Raw Text 使用 `Cmd/Ctrl+R`，不得抢占已用于终端的 `Control+\``；
面向用户的「显示」菜单不暴露 Reload 或 Developer Tools。

Document 的上下文 chrome 以 pointer modality 为主，不是常驻 toolbar。
唯一的静态例外是键盘方向导航建立的 visible structure selection：
选区附近保留一行无阴影、低对比但文字清晰的语义摘要；
普通 Shift 文本扩选不主动显示。
鼠标靠近选区或摘要时，同一浮层原地增加第二行紧凑操作；
离开后只收回操作行，不清空 selection 或语义摘要。
鼠标从选区移向浮层的途中，只要 pointer 仍在移动，展开态不能因跨越间隙而卸载；
pointer 或 focus 已进入浮层时不计时收回。pointer 离开浮层并在远处停止后才恢复简洁态。
这个保留状态只做本地命中与短时 idle 判断，不延迟显示、输入、selection 或 provider 检查。
鼠标建立或经过其它 source-backed selection 时，直接显示同一浮层的展开态。
普通块入口默认关闭；
关闭模式不解析或显示普通块入口，也不影响选区工具条与空段落快速插入 `+`。
「显示 → 块控件」把“关闭”放在第一项，并可开启“鼠标靠近光标所在段落时显示”、
立即 hover 或鼠标静止 500ms 后 hover。
caret 模式绑定当前折叠 caret 所在的 provider-confirmed block：
caret、source revision 或 render generation 变化时解析一次 AST/context 与 rendered boxes；
之后鼠标移动只在 renderer 中比较已缓存的 boxes，靠近该块时显示、离开时隐藏，
不能再次发起 hit mapping 或结构查询。
只有两种 hover 模式才根据 rendered hit 解析新的 source-backed block；
延迟模式中的新 movement 取消 timer 并失效旧 async chain。
hover probe 只有解析出另一个有效 target 时才替换最后一个有效控件；
无映射、无结构、pending、失败或没有 rendered boxes 的 probe 保留旧 target。
块入口与正文的水平间距使用 Typst 页面坐标定义，再转换为当前页面宽度的百分比，
随页面缩放而变化，不使用固定屏幕像素。
鼠标经过 canonical source 中由两个换行形成的空段落时，在 caret 左侧显示快速插入 `+`。
未展开的块入口继续遵循普通 transient chrome 规则；
块菜单一旦展开，就锁定当前 captured target；
后续 pointer move 与离开 Document surface 都不能替换或隐藏它，
直到用户点击菜单外、按 Escape 或窗口失焦。
任意键盘导航、输入或 IME 开始都会立即隐藏未锁定的 pointer action、块入口和空段落入口，
之后只有新的 pointer movement 才重新显示；
新的键盘 structure selection 仍可建立自己的被动语义摘要。
上下文 chrome 显示期间 Whitespace Hints 必须隐藏，不能叠在同一 caret/anchor 上。
选区浮层复用 Lens 的 viewport-aware 布局，完整避开 selection；
优先放在下方，空间不足时放到上方，不能覆盖被选内容。
exact selection 若是 provider 通过 Typst AST 确认的函数调用，
摘要显示 callee、至多两个未截断的显式参数，
并把 content argument 与其余参数显示为数量；renderer 不扫描源码识别函数名、参数或括号。
短 named argument 在展示态是普通文字，点击该值后才变为按初始内容自适应宽度的输入框。
编辑复用 inline Source Lens draft preview，canonical source 只在成功确认后改变；
Enter 确认并让输入框失焦，Escape 取消，点击浮层外时有效 draft 确认、无效 draft 恢复。
展开态可新增 named argument，或删除当前显示的 named argument；
增删只能应用 provider 对 exact AST function call 返回的 source command plan，
并拒绝 stale selection/revision。
新增参数把该 plan 收敛为完整 function call 的 inline Source Lens draft；
Enter 立即请求 exact draft 真实编译，成功才写 canonical source，
失败则恢复原调用与 selection。
完整表格 selection 的摘要显示 table inspection 返回的列数与行数；
其余复杂表格参数继续通过可视化表格工具编辑，不能把外层 figure 参数误当作 table 参数。
普通选区显示 provider-confirmed block/style 状态，提供 Strong Emphasis、Emphasis、Underline、Raw Text、
Highlight、Strikethrough、Text Color、扩大/缩小选区与打开 Lens；
扩大选区只使用 provider selection ladder 返回的下一层用户可理解语义范围，
不能显示 `ContentBlock` delimiter、`Args` 或其它仅属于 parser 的中间语法壳；
Strong、Emphasis 等 inline markup 必须连同真实 delimiter 作为一个完整层级；
缩小选区回到本次 ladder 的上一层，没有上一层时按钮禁用。
扩大/缩小按钮的 tooltip 显示当前平台快捷键。
文字颜色按钮只提交六位十六进制颜色，provider 负责生成或更新真实 `text(fill: …)` source command。
选区的更多菜单始终只复制或剪切 canonical source；
也可展开侧栏，把同一 source-backed selection 显示在 Nodes；
列表项按 provider context 追加缩进与提升。
当前 exact selection 等于 provider 投影的 syntax node range 时，
按该节点逐项返回的能力追加“复制到下方”“在下方添加”或“删除”。
外层 block context 与内层节点 range 可以不同；
positional argument 可以只支持复制，局部文字不能获得结构操作。
块类型入口提供 Paragraph、Heading 1–6、Bullet List、Numbered List 与 Term List 的 exact provider source command。
块入口还提供列表缩进/反缩进、编辑源码、复制、剪切、删除和在下方添加；
这些动作只使用入口捕获的 exact source revision、render generation、block range 与 canonical source，过期后静默拒绝。
删除范围及相邻 Paragraph Break 由 Typst AST/provider 规划；
“在下方添加”先写入真实 canonical 空段落，
待新 revision 得到 rendered mapping 后再把 Quick Insert 锚定到该段落；
preview placeholder 不进入 source、history 或 clipboard。
provider 确认局部文字选区位于可编辑 table 时，
保留普通行内格式按钮并追加表格工具入口；
新 caret 必须位于前后两个真实 paragraph break 之间；随后输入的内容不能并回相邻块。
点击该入口先把当前 selection 提升为 inspection 返回的完整 table/figure range，再用同一范围打开可视化表格。
只有 selection 已经等于完整 table range 时，行内格式按钮才改为表格工具入口与 Lens。
AST 确认的 Mermaid raw block 仍以对应可视化编辑器入口与 Lens 替代行内格式。
段落、标题、列表、raw、math、mixed 与 style 状态必须来自当前成功 artifact 的
Typst AST/provider；
renderer 不按 SVG/DOM/可见文字或 source regex 猜测。
所有异步结构检查与 rendered boxes 必须绑定 exact workspace revision、generation 和 source range；
hover hit 也绑定同一 artifact，迟到结果不能迁移到新位置。
同一 provider-confirmed block 内可以复用已验证上下文。
工具条自己持有 pointer sequence；
鼠标操作不得清空选区、触发页面 hit test 或把键盘焦点留在按钮上。
键盘打开选区“更多”菜单时，焦点进入首个操作；
方向键在操作间循环，Escape 关闭并回到“更多”按钮。
不可见或正在退场的块入口、空段落 `+` 与链接编辑入口，
不能留在 Tab 顺序或辅助技术树中。

「插入 → 公式转换」持久化选择 MiTeX（保留 LaTeX）或 Tylax（生成原生 Typst）。它是 paste、Import Content 与视觉公式工具的同一偏好，不为每个入口维护独立开关；
菜单、Import Content 和视觉公式都能修改它，并默认使用 Tylax 生成原生 Typst。
应用菜单保留完整的解释性名称，并将 Tylax 排在 MiTeX 前；工具 panel 使用带可访问名称的紧凑下拉框，不重复显示「公式转换」label，选项仅写作 `Tylax` 与 `MiTeX`。

「插入 → 数学 → 可视化公式」打开按需 MathLive 工具，打开时固定当前 Document、Source 或
Preamble caret/selection，提供行内/块级选择、
可同步修改的 MathLive 与 LaTeX source，以及真实 Typst 编译预览和生成源码。MiTeX 模式由 provider 在 exact insertion scope 复用可见绑定，缺失时使用局部 import；
Tylax 模式生成原生 Typst math。只有最新公式对应的 provider plan 编译成功且 target snapshot 未变化时才允许插入，确认形成一次 canonical source transaction；
modal、MathLive state 和 preview 都不是文档状态。

「插入 → 可视化表格」用 typed rows/columns/header/preset draft 生成普通原生 `table`，
也可以明确生成带编号与 caption 的 `figure(table(...), caption: ...)`。
网格以当前单元格为目标插入或删除任意行列，并把带 tab/newline 的 spreadsheet clipboard
区域作为矩形粘贴；
它在确定的 24 列/200 行上限内扩展 typed draft，单个普通文本 paste 仍留在当前 cell。
普通点击选择当前 cell，直接拖过多个 cell 或 Shift+点击扩展为矩形 selection；合并生成原生
`table.cell(colspan: ..., rowspan: ...)[...]`，拆分保留 anchor cell 内容。
从文字编辑态按下时，同一 cell 内拖动继续使用原生文字 selection；pointer 越过真实 cell 边界后，
切换为以起始 cell 为 anchor 的矩形 selection，合并按钮必须立即跟随该范围启用。
网格提供 spreadsheet 式行号、列标、左上角全选、A1 range 状态和独立 active-cell 编辑栏；
点击行号或列标选择整行或整列，Shift 继续扩展当前矩形。
cell 未进入文字编辑时，方向键、Tab、Enter、Home 和 End 在单元格间移动；
Shift+方向键扩展矩形，F2 或双击进入文字编辑；
编辑时 Enter 提交并移动，Alt+Enter 插入换行，中文 IME 与普通输入仍同步写入 draft。
矩形 copy/cut/clear 保留 spreadsheet TSV 语义，单值 paste 可填满当前矩形；
`Cmd/Ctrl+D` 与 `Cmd/Ctrl+R` 分别从首行向下、从首列向右填充。
右键菜单提供 copy、cut、clear、fill、merge/split 和当前 cell 对应的行列结构操作。
行列增删必须同步移动或缩放 typed span；
矩形 paste 与新 header boundary 相交时先拆分相关 span，
不能留下隐藏 cell source 或跨 header 的非法合并。
跨 header boundary 的矩形仍显示完整选区，但合并按钮必须解释不能跨越表头；
用户可以只选同一区域，或明确关闭 header row 后再合并。
modal draft 自己持有撤销/重做历史；连续单元格或 caption 输入合并为合理的一步，
结构和样式动作各自成步。`Cmd/Ctrl+Z`、`Shift+Cmd/Ctrl+Z` 与「编辑」菜单只操作 draft；
确认插入或更新时仍只形成一次 canonical source transaction。
既有目标只在 compiled `TableElem` 或 compiled `FigureElem` 的直接 body 是同一个 `TableElem` 时识别；
`table` 与 `std.table` 都沿用这条 native element 语义，不按 callee 文本分叉。
对自定义 wrapper，exact AST `FuncCall` 的真实 trace 必须只产生一个 `TableElem`，
且 compiled logical cell sequence 必须与调用末尾连续的 source-backed positional arguments 一一对齐；
任何可直接映射的 compiled cell body span 都必须落在同槽 argument 内；
这时 provider 以外层调用作为 table source scope，并可继续识别直接包含它的 source-backed figure。
函数名或 `-table` 后缀只用于用户命名，不构成表格证据；一次产生多个 table 时保持普通结构编辑。
provider 优先从 compiled `TableCell` 的真实 body span 恢复 cell；
wrapper 改写 body span 时，从已验证的一一对应 source argument 恢复原 cell expression，
因此 content block、函数调用和其它稳定 source expression 都能逐格编辑；
figure caption 必须有稳定 source range。
编辑既有 table figure 时，provider 只替换真实 table 与 caption 子范围，
保留 placement、label 及其它 surrounding figure source。
自定义 `columns`、`rows`、`align`、`inset`、`gutter`、`fill`、`stroke` 或 cell style
只要每个可见 cell 与 caption 都有稳定 provider source range，就进入“当前源样式”模式。
内容编辑只替换变化 cell/caption 的 exact source-backed body。
若 compiled cells 还能唯一映射到连续的 AST cell argument sequence，
行列、合并与拆分直接重写该序列；列数变化只更新 provider 确认的 `columns` expression。
tuple `columns` 的既有轨道由 provider 在当前表格 draft 中携带来源身份；
保留列逐字复用原轨道，新列使用 `auto`，删除列只移除对应轨道。
wrapper 的唯一前置 string 轨道序列若与 compiled columns 一一对应，也由 provider 保留为不透明轨道；
插入列复用相邻轨道，删除列只删除对应轨道，不按函数名解释其含义。
每个可稳定映射的 cell 同样携带 provider source identity；结构操作移动该身份，
未改 expression 逐字复用，新增、改写或改变 span 的 cell 才重新生成 content expression。
这些身份只属于表格编辑会话，不进入 canonical source、系统 clipboard 或提交后的 source history。
其余 table options 与 surrounding figure source 逐字保留，不要求转换预设。
表头或 figure 包装等尚无无损映射的能力单独禁用；
用户仍可明确选择标准预设来转换源码。
动态生成、重复 cell 或不稳定 caption 继续进入 Lens/Split；
renderer 不按 `table`/`figure` 函数名、参数名、括号、SVG 或可见文字识别。

「插入 → Mermaid 图表」打开 source-first Mermaid 工具，提供八种 OpenFlowKit 图族模板、
Mermaid source、生成的 Typst source 与真实编译预览。
flowchart、state、sequence、class、ER、mindmap、journey 与 architecture
都可从既有 Mermaid source 导入结构化画布。
节点可拖拽，画布可缩放、平移和框选；支持的图族可新增或删除节点、连接节点、
编辑其语义字段，并通过 worker 中的 ELK 按显式方向排列。
画布沿用 OpenFlowKit 的选择/平移模式、底部浮动工具栏、缩放控制、右键菜单和右侧属性面板。
节点与连线支持双击编辑、复制、创建副本、粘贴、反向连接和键盘删除；
多选支持对齐与等距分布，flowchart 可把选区显式包裹为普通 Mermaid subgraph。
族别属性面板分别编辑 class、ER、journey、mindmap、architecture 与 sequence 的可序列化字段。
工具内语义撤销/重做只操作当前 Mermaid draft；确认时仍通过一次 canonical source transaction 落地。
画布几何只属于当前工具会话，不写入文档、clipboard、history 或隐藏 metadata。
对齐、分布、固定位置和前后层级同样只影响该会话的画布几何；
重命名、连接、复制结构、subgraph 和属性修改才会生成普通 Mermaid source。

既有 Mermaid source 是 canonical state；在第一次语义画布操作前必须逐字保持。
完整导入的图表可以直接编辑；只恢复部分结构、包含不能保留的 directive，
或使用 OpenFlowKit-only extension 时，必须先显示具体诊断并由用户明确确认转换。
不支持的图族或结构保持完整源码模式，不能静默删除源码或伪装成可编辑画布。
新图表使用局部 `@preview/mmdr:0.2.2` import，以覆盖八种可视图族，
并且每种模板和画布序列化结果都必须通过真实 renderer 编译。

编辑既有图表只允许 provider 找到 AST 确认的 block raw 且其语言为 `mermaid`，
并只替换该 raw node，保留用户周围的 show、layout 与 package 配置。
内容文字、函数名或渲染结果都不能被用来猜测 Mermaid。
插入和更新固定 exact source snapshot，通过一次 canonical source transaction 完成；
源自旧 revision 的预览、结构检查或 layout 结果不能落地。

「插入 → 快速插入」或 `Cmd/Ctrl+Shift+I` 打开锚定当前 Document、Source、Preamble 或 Lens
caret/selection 的紧凑可搜索 popover，空段落 `+` 复用同一个面板。
它像 Lens 一样先放在当前输入行正下方，空间不足时翻到正上方，水平限制在 viewport 内，不能覆盖触发它的输入行；打开时按自然内容和可用空间一次确定并锁定本次会话的宽高，空间不足时让列表内部滚动，搜索过滤不能让外框反复缩小或漂移。
如果当前 focus 不是可用的输入 target，popover 使用稳定的 viewport fallback；
`body`、document root 或覆盖整个 viewport 的容器不能冒充 caret anchor，把面板推到视野外。
它没有全屏 backdrop、大标题、说明文案、固定侧栏位置或 modal card；基础结构用紧凑 icon grid，常用和可视化工具用轻量列表。点击面板外或 Escape 关闭。
面板只负责检索和调度，不生成、解析或持有 Typst source；选择条目后由原命令或工具重新使用其 provider、target capture、preview 与 canonical transaction。
搜索支持中英文名称和常用别名，Up/Down、Home/End、Enter 与 Escape 可完整键盘操作；打开自 Lens 时属于 Lens-owned focus，不能因搜索框获焦提前提交或取消 Lens。
第一版不拦截普通 `/` 输入；只有 provider 将来能证明一个 source context 是命令触发位置时，才评估 slash command。

空段落 `+` 打开的 Quick Insert 位于所有普通插入项末尾，
并只提供一个「使用 Agent 写作…」二级目录；
普通 Quick Insert 或没有 exact 空行 caret 时不显示该目录。
二级目录第一项是通用的「与 Agent 对话」，
随后才列出适合插入位置的内置 Skills，并在目录内搜索完整 insertion catalog。
选择通用项或 Skill 时捕获当时的 workspace-relative 文件和 collapsed canonical source 位置，
然后打开右侧 Agent，显示可移除的插入位置附件、可选 Skill 与可编辑 prompt。
该动作不发送消息、不启动 turn，也不直接改文档；
用户可以继续修改 prompt 或附件后再明确发送。
caret 已移动、空行失效、source 不属于当前 workspace 或无法取得 exact range 时，
保持 Quick Insert 打开并拒绝建立猜测的插入位置。

「插入 → Package Preamble / 包前置配置」是主动维护的小型常用包 catalog，
当前只包含 Cheq、Codly、Zebraw、Theorion、CeTZ、Fletcher、Merman 与 Lovelace。
它以 active `.typ` 文件为 target，因此即使 Document 没有 caret 也可以打开；
provider 负责在真实 semantic prefix 生成 import/setup plan，modal 展示生成源码与真实 Typst 编译预览。
包选项只选择已定义的公开配置，不扫描或改写已有调用；确认后作为一次 canonical source transaction 提交。
它不是通用 package 安装器、版本浏览器或 cache manager。

「插入 → 定理环境」展示 Theorion 0.6.0 的完整维护 catalog：
15 种可编号或不编号的 theorem frame、proof/solution/conclusion，
以及 default cosmos 提供的 emph、quote、note、tip、important、warning、caution 和 remark block。
选择环境后，provider 在 exact workspace 中真实编译探测该环境对应的 binding；
不能用 `theorem` 的可用性代替其它环境，也不能由 renderer 拼接函数名或源码。
binding 已存在时，为当前捕获的 Document、Source、Preamble 或 Lens target 规划所选环境；
binding 不存在时，额外展示 Theorion 的 simple、fancy、rainbow 与 clouds 四种配置及真实编译预览。
确认后把固定版本 import、所选配置、`show-theorion` 与所选环境调用放在同一个 source plan 中，
一次 Undo 同时撤销 bootstrap 与环境。
Quick Insert 把定理环境、字体设置与 Package Preamble 放在「可视化工具」组中，
避免入口因结构网格滚出视野而难以发现。
该组按公式与符号、表格与定理、图表、文档配置排列；
不同语义的相邻动作使用可区分的图标，不能让公式与定理、标签与引用或两种图表共用泛化图标。

全部 source-backed 可视化工具的 Typst preview 使用 last-successful 语义：新计划或新编译 pending 时保留上一份成功页面，不用 spinner 替换已有内容；
首次还没有页面时才显示编译状态。每个工具都提供简短的「Blank document / 空白文档」选项，只改变临时 preview workspace，不改变最终 source edit、target 或 history。
工具的确认操作在 planning/compiling 期间保持稳定可用，不随每次输入在 enabled/disabled 之间闪烁。用户在 pending 时确认，只记录对当前 generation 的一次确认意图；
最新 source draft 真实编译成功后才执行一次 canonical insertion，后续输入、刷新、编译失败或 target 失效都会取消该意图。
刷新只在读取外部编辑器当前内容的短暂阶段锁定，不能被后续 Typst 编译阶段长期锁住。
全部同时提供 Typst preview 与生成源码（或 source patch）的可视化工具，结果栏 tab 统一只写作 `Preview / Source`，共用同一块内容区域，每次打开默认显示 Preview，不用上下分栏。
工具内的 Typst 页面使用窄 gutter 并按可用栏宽完整缩放，避免为了装饰留白而缩小可读内容。

## Window Chrome

默认窗口接近 Zen mode:

- 文档标题属于原生 titlebar 或等价 window chrome，不在 Document 内容顶部重复显示。
- 顶部两角只保留高价值入口，例如侧栏和 Document/Split 切换。pointer 靠近哪一侧，
  按钮组就停靠在哪一侧；两侧顺序互为镜像，侧栏按钮始终最靠近可用编辑区域边缘。
  浮动按钮只属于 Document 视口；左侧停靠以 Document 左缘为准，
  展开的 workspace 侧栏和 Split 的 Source 面板都不被浮动按钮覆盖。
- Document 纸面、正文与可输入空白统一使用文本 I-beam；按钮、菜单、浮动工具与其他明确控件使用桌面默认光标，
  控件内的文本输入仍使用 I-beam。
- 控件在鼠标静默时完全隐藏；鼠标移动到 titlebar 或相关热区附近、键盘 focus-visible、或控件正在交互时才淡入。触发范围是“靠近”，不是必须精准 hover 到不可见按钮。
- 隐藏控件不应占据可点击热区，避免拦截文档交互。
- 不显示常驻 toolbar、状态栏、字数面板、错误面板或 inspector。

首次启动默认只显示 Document；工作区侧栏收起，Split 关闭。
打开单个文件、新建 Draft，或为无 main 工作区第一次选择 main 时，也先进入 Document-only。
若打开后的首次真实编译失败，则为当前 workspace 自动打开 Split；
侧栏仍遵守用户原有状态。

首次成功编译或后续页面方向发生变化时，
若第一张真实物理页宽度大于高度且尚未进入 Slides Mode，显示数秒的低干扰切换建议；
判断只读取成功编译产物的真实页面尺寸，不能解析源码或猜测幻灯片框架。
同一文档保持横向期间的普通重编译不能重复提示；
打开另一文档，或先回到纵向再变为横向时才可再次提示。
用户确认后进入现有 Slides Mode；
选择「不再提示」会持久化为全局偏好，并立即停止后续建议。

空文档也直接进入可写状态，不显示 landing page。首次真实内容尚未准备好时，使用 loading 状态，而不是展示示例正文。

## Document Surface

- 页面使用清晰 SVG，不默认光栅化。
- SVG 宽度跟随 Document 可用宽度；Document 不出现横向滚动条。
- 页面贴合预览区域，不额外添加左、右或顶部装饰边距。
- 多页之间只用窄的 `#fafafa` 浅灰间隔表达分页，不增加卡片边框或投影。
- SVG 内部的 Typst 页面边距属于文档本身，Tylina 不裁掉。
- 语义文本层、`foreignObject` 或调试层不得可见、可选或可交互。

「显示 → 幻灯片模式」与右上角的投影幕按钮控制同一个开关，默认关闭；
它只改变 Document 的分页呈现，不进入 Presenter，也不替换 Document 编辑面。
开启后，Document 或 Split 右侧一次只显示一个真实物理页面，
并在剩余空间内按页面宽高比完整自适应；画布使用中性浅灰，
页面没有 fill 时以白纸呈现，
并使用轻量纸张投影。
Preamble Area 最多占 Document 可用高度的一半，内容更长时在 Preamble 内垂直滚动，
幻灯片区域始终保留至少一半高度。
底部只保留紧凑的页导航、演讲者备注、Presenter 与退出控制。
进入 Slides 时，既有侧栏工具覆盖层立即切换到 Outline；Outline 内容变为 filmstrip，
Workspaces/Files 主视图不增加第三种 Slides view。
退出后恢复进入前的 Outline、Labels、Bib、Nodes 或关闭状态。
Outline 标题栏在关闭按钮左侧提供大纲/缩略图切换；Document 与 Slides 各自保存 nullable 偏好。
`null` 分别解析为 Document 大纲和 Slides 缩略图；只有用户主动切换才写入对应模式偏好。
因此进入 Slides 默认看到 filmstrip；用户仍可在 Slides 使用普通大纲，
也可在 Document 使用缩略图。
缩略图复用当前成功的 long-lived render session，按 physical page 直接生成独立 PNG；
不能序列化整份长 SVG 后按 offset 裁切，也不能启动第二次编译。
active page 与 filmstrip viewport 邻域才提出 raster demand；每页使用自己的真实宽高比，
分辨率只取 48/72/96/120 PPI 四档，页面缓存上限为 24。
侧栏宽度在同一档内变化不能反复重绘；已经取得的较高清晰度在当前文档内保持 sticky。
普通内容更新延迟合并，新增、删除、复制和重排造成的页结构变化优先刷新；
新 physical page 的卡片与宽高比必须先同步出现，PNG 可以随后安静补齐。
pending edit 或编译失败保留上一份成功图片；
离开缩略图视图或切换文档必须释放 PNG 与对象 URL。
React effect 重启或视图重新挂载后，已撤销的对象 URL 不能被当作有效缓存复用。
同一 canonical revision 上的 anchor、inline-markup 或其它 preview-only 编译不能让 deck inspection
回到 loading，也不能触发重复分析或清空结构动作。
左侧缩略图支持直接拖动重排和右键上移、下移；
只有 provider 已证明完整 source owner 的逻辑页可以移动。
拖动以目标缩略图中线区分 before/after，显示唯一插入线；
指针靠近 filmstrip 上下边缘时连续自动滚动，drop 后仍只提交一次 provider move。
Touying 一级 Heading 由 provider 标为节，并在 filmstrip 中显示节分隔；
备注页显示紧凑的 notes 标记，不能从源码前缀或标题文本猜测这两种状态。
filmstrip 仍逐张呈现 physical pages，但动画角标显示 provider 的真实 `overlayIndex/subslideCount`。
同一 subslide 的自然溢出页共享角标；只有一个 subslide 时不因溢出页数显示虚假的 `1/N`。
同一 subslide 包含多张 natural-overflow physical pages 时，另显示独立的溢出页序号；
它不能改变或冒充动画序号。
右侧编辑反馈更新 active highlight；用户手动浏览 filmstrip 后，迟到的 feedback 不能抢回滚动位置。
显式激活缩略图或结构操作仍可把新的 active page 带入 viewport。
Document 模式的缩略图激活只把对应 physical page 垂直居中并更新 filmstrip active page，
不得修改 source caret/selection、compile revision、history 或打开 Split/Lens。
缩略图列表使用 roving focus；方向键只切换当前页，`Option/Alt + ↑/↓` 重排逻辑页，
`⌘/Ctrl + D` 复制，Delete/Backspace 删除，`Shift + F10` 打开当前缩略图菜单。
Slides 模式中点击或方向键激活缩略图时，源码入口使用 provider 返回的 `entryCaret`。
`entryCaret` 只更新右侧编辑反馈；filmstrip 继续持有 DOM focus，
用户主动点击正文后才交给 Document。
Heading 页落到页体末尾；content-call 页落到 content body 末尾，空 `#xxx-slide[]` 落在 `[]` 内。
入口 target 未被 provider 证明前不提交 source caret，也不能退到 Split/Lens；
空 body anchor 若改变 physical page 数，在 frame 写入 DOM 前丢弃本次 caret，
保留已激活页面与 canonical source。
连续点击不同缩略图时，只有最后一次 provider target 请求可以提交；
迟到的几何或 target 不能把页面、caret 或焦点拉回旧缩略图。
空 body 所需 anchor 只能进入 preview，不得进入 canonical source、history、Monaco 或 clipboard。
菜单支持方向键、Home/End、Escape 与按标题键入定位，并在关闭后恢复触发点焦点。
新建按钮是 filmstrip 滚动内容的最后一项，
仅在滚动到底部时出现，不能占用侧栏固定底栏。
这个入口总是追加到 provider 返回的最后一个 logical slide 之后；
缩略图右键的「在此页后新建」才使用当前所选 logical slide。
缩略图右键的「在此页后新建」与列表末尾的新建菜单都锚定各自触发点，
使用 viewport-fixed 定位、边缘夹紧与垂直翻转，不能跳到侧栏左下角。
菜单挂到全局 overlay 层，并以 filmstrip 可见底边而不是窗口底边夹紧；
不能被侧栏工具 dock 或局部 overflow 遮挡。
deck inspection 就绪后立即预分析 custom constructors；
初始预分析使用 deck 末尾 insertion point，使底部新建菜单直接复用结果。
右键菜单使用自己的 insertion point；不同位置可以有不同结果，
同一 revision 与位置必须 single-flight，5 秒未完成则进入稳定失败状态并忽略迟到结果。
新建菜单先同步显示 adapter 固定入口，再加入当前 revision 中经真实编译证明的候选；
custom candidate 的 callee 名称必须以 `slide` 结尾，且后缀不能替代编译证明；
候选只需唯一新增一个 logical slide，可以同时生成多个动画步骤或自然溢出页；
菜单筛选不能要求新增 physical page 数等于一。
同一 callee 的零参数与 content-body probe 都通过时，
只有 placeholder 在新增 logical slide 中拥有真实 rendered mapping 才优先 content body；
被函数忽略的 body 不能压过有效的零参数调用。
分析期间不能阻塞固定入口，也不能把临时 completion 文档、probe source 或
placeholder 写入 canonical source。
打开菜单直接读取 workspace 的 discovery state，不能复制一份会过期的 loading/items 局部状态。
异步结果只允许让菜单从 loading 变化一次；程序化 `scrollIntoView` 不能关闭菜单，
滚轮、触摸/滚动条指针或菜单外点击才关闭并恢复触发点焦点。
结构操作等待候选编译时，相关按钮、拖动与 speaker-note 保存暂时禁用；
不能提交并发动作；filmstrip 必须显示正在更新或失败状态，不能只静默禁用。
duplicate/delete/move 的启用状态直接消费 provider 由同一 source-plan planner 计算的 capability；
renderer 不能仅凭存在 source range、相邻索引或 outline role 自行推断可操作。
缩略图右键菜单把「复制幻灯片」与「新增动画步骤」分开。
复制保留整个 logical slide 的全部 subslides；新增动画步骤只在 provider 标明安全页体时启用，
并须在候选编译后证明目标 subslide 数恰好增加一。
重排与复制都以完整 logical slide 为操作单位；重排完成后保留操作前 active physical page 的
逻辑页身份和组内物理页序号，不能由 Heading 在 outline 中的另一处渲染把页面拉走。
新增或复制完成后聚焦新增 logical slide 的对应 physical page；删除后优先聚焦上一 logical slide
的最后一张 physical page，没有上一页时才聚焦下一 logical slide 的第一张。
新增动画步骤后聚焦新 subslide 的第一张 physical page；这些落点都来自 candidate inspection，
不能用源码位置、页数差或 Heading 顺序猜测。
结构动作的 page focus 在 canonical frame 或紧随其后的安全 anchor frame 到达时都保持有效；
临时 caret 被页数保护拒绝，不能让 outline feedback 抢走 provider 已确认的目标页。
Touying 当前页没有 note 时不显示空白备注面板。
底部控制条分别提供「新建演讲者备注」与「常态显示/隐藏备注」按钮；
新建会显示并聚焦编辑器，
已有 note 根据显示状态呈现，横向分隔条支持 pointer 与键盘调高、调低。
尚未保存的 note draft 在普通切页时保留，保存仍须先通过候选编译；
取消才明确丢弃本页 draft。
一个 logical slide 只有一个可编辑 note owner 时，
全部 subslides 和同一步的自然溢出页显示并编辑同一 note；
多 note 仍按 compiled metadata 显示，歧义 source owner 保持只读。
只有控制条持有焦点时，左右/上下、Page Up/Down、Space、Enter、Home、End 与 G
使用 Presenter 的翻页语义；
正文持有焦点时继续执行完整 Document caret、selection、输入、IME、Lens 和 pointer 编辑语义。
Slides 主舞台的垂直滚轮或触控板手势切换上一张或下一张 physical page；
一次触摸板手势只翻一页，惯性尾部不能继续翻页；
尾部衰减后的新输入脉冲立即开始下一次翻页，不能要求用户等待惯性完全停止；
横向滚动、缩放手势和可编辑控件保留自己的滚轮行为。
Document 与 Slides 复用同一 preview zoom；触控板 pinch 直接缩放，鼠标滚轮只有配合
Ctrl/Cmd 才缩放，普通 Document 滚动与 Slides 翻页语义保持不变。
预览 surface 直接持有可取消的原生 wheel listener；处理 pinch 时同时阻止浏览器页面缩放，
不能通过被动事件监听调用 preventDefault，也不能全局禁用浏览器的缩放与无障碍快捷键。
缩放使用 Tinymist 的 10%–1000% 离散倍率；细碎 wheel delta 累计到同一阈值才跨一档，
不能把一次触控板手势中的每个事件都当成一次缩放。
缩放尽量保持 pointer 下的文档点；SVG、caret、selection、Lens 与 hit target
必须作为同一个布局整体变化，不能只 transform 可见图像。
倍率偏离 100% 后才在页面顶部的 contextual chrome 挂载 Reset；
按钮随该 chrome 显现，重置后立即移除，不能占用 Slides 底部控制条。
Document 或 Source 的真实反馈移动到另一物理页时，当前页随之切换；
用户只通过控制条翻页时，未变化的旧反馈不能立即把页面拉回。
外部编辑 transition 的每个新 mapped focus 也属于真实反馈；跨物理页的 AI 改动必须逐项切换到
当前变更页，不能只停在第一次或最后一次改动。
同一 source range 在 outline、目录或其它生成内容中重复渲染时，Slides 跟随 provider 返回的
最末 physical-page occurrence，不能让较早的派生副本长期占有 active page。

Caret 必须清晰但不突兀。默认从实色开始，短暂停留后连续淡出到透明；
新的 source-backed feedback 立即从实色重新开始，不能用实色与透明的离散交替模拟闪烁。
等待新 compile/mapping 时保留 last-known caret 的连续视觉反馈，新位置返回后才替换或移动；
旧位置不能参与 hit test、navigation、target classification 或工具锚定。
「显示 → 平滑光标动画」默认开启并持久化，控制 Document、Source、Lens 与 Preamble 的 caret
位移过渡；
关闭时直接移动，系统请求减少动态效果时同时停用位移与闪烁动画。
颜色应根据背景保持对比，深色内容上可变亮，浅色内容上保持深色。
Caret 可以随背景反色，但中英文字形边界和复杂背景上，整条笔画仍须连续。
Selection 高度应与当前位置文本和 caret 一致，不只覆盖字形上半部。

当键盘导航把当前反馈移出视口时，Document 只滚动到足以看见新 caret、selection 或 lens 的位置，不把所在页面强制吸到顶部。
用户主动滚离当前反馈后，未变化的 source-backed caret/selection 不能因迟到的编译、remap 或相同 geometry 刷新再次抢回视口；
只有反馈身份真实变化、用户明确请求返回 Document，或 Lens/查找等当前 editing surface 改变时才重新 reveal。

## Source 与 Split

Split 默认左 Source、右 Document，分隔线可拖动并记忆比例。

工作区侧边栏展开后也使用右缘的窄分隔线调整宽度，支持 pointer 拖动与键盘左右/Home/End，并记忆上次宽度。宽度必须夹取在可用范围内，窗口变窄时优先给编辑区保留可用空间；
分隔线只在 hover、focus-visible 或拖动时显示强调色，不能形成常驻粗边框。

- Source 获焦时遵循普通 Monaco 编辑语义。Document 的结构 selection、placeholder 和自动 lens 规则不能侵入 Source。
- Document 获焦时，Source 只被动镜像 source caret/range；不能同时显示 Monaco 原生 selection 和 Tylina mirror selection。
- Source 默认自动折行，滚动条轻且窄。
- 语法高亮来自 Tinymist TextMate grammar，语义高亮来自真实 Tinymist semantic tokens。
- 全部 canonical UTF-8 text 都可在 Source 打开；Markdown、JSON、YAML 等已知扩展名使用 Monaco 原生语言模式，但只有 Typst 文件绑定 Tinymist 语义能力。
  文件树只对真正不可打开的 byte resource 弱化显示，不能因为普通 text 不能设为 Typst main 就显示为不可用。
- Completion、hover、diagnostics、inlay hints 和其它 LSP UI 应克制。补全选中项保留当前主题的正常文字前景色，只用浅背景和匹配高亮表达 focus，不反转成白字。无结果时不显示占位弹层；
  刷新时尽量保留上一份仍然有效的真实结果，避免闪烁。
- Document 与 Source 的 selection、scroll 和 active file 同步应尽力而为，但不能阻塞 Source 的自由编辑。
  Source 获焦时，当前 Typst caret/selection 通过真实 provider mapping 作为右侧 Document 的被动 mirror overlay；
  collapsed caret 映射成功后尽量放到右侧视口纵向中央，靠近文档上下边缘时服从实际 scroll bounds，Source 扩选仍只滚动到足以看见反馈的位置。
  pending、stale、不可映射或非 Typst source 不显示猜测反馈，也不把 mirror 写回 Document editing selection。

## Source Lens

Lens 是贴近当前范围的临时源码编辑面，不是 modal、属性检查器或 document-flow 内容。

布局原则:

- 优先放在全部 selection boxes 的下方；空间不足时放上方，再选择视口内不遮挡目标的位置。
- 只受 Document 可视区域约束，不被单个 SVG 页面边界限制。
- 左边缘尽量与 selection 左边缘对齐；超出视口时整体平移，而不是制造横向滚动。
- 宽高随内容增长。短内容保持单行和短宽；多行内容尽量利用可视空间，达到最大高度后才出现内部滚动。
- Lens 不覆盖正在编辑的 selection；必要时在上、下候选区继续移动。
- 用户可以临时拖动 lens，位置只属于当前会话。
- 四条边都可直接拖动：左/右边只改变宽度，上/下边只改变编辑区高度；
  拖动时保持相对边固定，最小尺寸与最大范围都夹取在当前 Document 可见区域内。
  四角不是独立 resize target，手动尺寸只属于当前 Lens 会话。

视觉原则:

- Lens 本体轻、清楚，语法高亮和 caret 是主要内容。
- Lens 不显示 inlay hints；completion、diagnostics 与其它源码能力仍按当前 draft 工作，
  不能让提示占位改变编辑器的自适应高度。
- 确认与取消是 lens 外侧两个紧邻的圆形 icon 按钮，保留细描边；不塞进编辑器内部，不形成 toolbar。
- 不显示多余标题、说明、快捷键文字或大面积错误区。
- 错误复用全局轻量错误位置或贴近当前 editing surface 的提示，不在 lens 下方堆醒目面板。

交互原则见 `document-editing-model.md`。Lens 必须使用 Monaco/Tinymist 能力，
并保持 Enter 确认、Escape 取消、边界方向键离开和外部点击 finish 的统一语义。
Trigger Lens 等待精确页面锚点时已经是可编辑 owner：
快速输入、Backspace/Delete、方向键、selection、copy/cut/paste、IME 与 undo/redo 都必须保留；
显式 rich/Markdown paste 等真实 Lens/Source/Document fallback 挂载后再转换，取消时不能迟到粘进未来会话；
Monaco 出现后不能重置 draft、caret 或本地历史。

## Workspace 侧栏

侧栏默认收起，由右上角入口打开。它不是常驻 IDE explorer。

侧栏只在两个视图间轮换:

- Workspaces: 最近工作、Draft、单 `.typ` 文件和 workspace 文件夹。
- Files: 当前 session 已知条目的文件树。

Git 使用已有侧栏的按需工具面，并在 Web File 菜单保留入口。
它区分已暂存改动、未暂存改动和本地提交；普通输入和自动保存不在顶栏显示 Git 状态文字。
提交说明、作者和暂存内容可以在提交前检查；暂存后继续输入不会自动加入同一次提交。
提交与推送是独立动作，工作区资源也属于 Git 版本。
文件比较是只读视图，关闭后回到原调用位置；异步读取不能丢失焦点返回目标。
提交说明草稿在同一浏览器会话中随工作区保留，关闭工具面或刷新不会清空。
GitHub 连接说明凭据用途和保存范围；退出账户保留本地文档与提交。
Git 沿用大纲、文献与 Nodes 的标题栏、图标尺寸、文件行和悬停样式；
历史与刷新进入同一标题栏操作区，拉取与推送使用分支旁的图标按钮。
底部工具入口保留文字，窄侧栏改为图标在上、文字在下；
全部控件仍可键盘到达，账户操作不能被底部 dock 遮挡。

Git 分支名打开可搜索的分支列表，分支名可包含目录分隔符。
Electron 提供本地分支的创建和切换；有未提交改动时保留文件并提示先提交。
已配置跟踪分支时，Electron 使用系统 Git 凭据提供非强制推送，不显示浏览器 Token 表单；
没有跟踪分支时不猜测发布目标。
Electron 拉取先保存当前输入并 fetch，再复用同一审阅窗口；打开窗口时正文、HEAD 与 index 保持不变，
保存、fetch 与建立审阅计划期间显示可取消的模态准备层，不让焦点回到 Document 继续输入。
确认后才 fast-forward 或生成本地 merge commit，并重新加载受影响的 workspace 文件。
Browser 列出远端分支，每个分支保留独立浏览器工作副本，切换前保存最新输入。
拉取与推送位于侧栏，拉取先审阅远端变化，确认后才更新文件；
存在本地未提交改动时先要求提交，不隐式暂存或覆盖。
冲突允许选择本地、远端或共同版本；文本还可编辑包含自动合并部分的独立草稿，
明确使用编辑结果后才算解决。所有冲突解决后统一应用，取消不改变文档与 Git HEAD。
解决方式使用下拉选择，比较与编辑通过带 tooltip 的图标切换；提交作者按需展开。
改为手工编辑时清除该文件已有的解决选择，必须再次确认编辑结果才能应用拉取。
草稿编辑保留 BOM 与换行格式，窄窗口中比较、作者和确认操作均可见、可键盘到达。

真实 workspace 打开后默认进入 Files。
单文件和 Draft 默认留在 Workspaces，但用户可以手动进入 Files；
切换视图本身不能打开 Source 或切换 main。
单文件只列出已打开的文件，不能扫描父目录；
该投影只用于定位和打开 Source，不提供创建、重命名、移动、导入或删除；
需要修改父目录时，用户应把目录作为 workspace 打开。
Draft 列出其草稿目录中已知的文本与资源。

Workspaces:

- 最近项显示名称、路径和当前 main 文档的轻量摘要；workspace 也持久化该摘要，使搜索可以按工作区内容描述命中。
- 行本身就是打开入口，不再放一个“打开”按钮。
- recent identity 必须包含 kind；单 `.typ` 文件与其父目录 workspace 即使共享 runtime root，
  仍是两个可分别打开的 session。
- 当前项不可重复打开，避免重入 loading；打开 workspace 后立即进入 Files，
  没有 main 时用 workspace empty surface 替换旧 Draft 或单文件 preview。
- 删除 Draft 表示删除 Tylina 持久化草稿，需要明确确认；移除文件或 workspace 只从 Recents 删除，不碰用户磁盘。
- Draft、单文件与 workspace recent 使用同一组路径操作：显示简介、默认应用打开、
  复制完整路径和在系统文件管理器中显示。Draft recent 默认作用于 main 文件；
  Files 中的 Draft 条目作用于所选条目。UI 只提交 workspace root 与虚拟/原生 path，
  系统操作和复制结果必须使用 main 解析后的真实路径。
- 列表末尾保留无边框、默认空白的操作位；
  鼠标靠近后在中间显示新建和统一打开图标。
  新建图标打开「新建 Draft / 从模板库中选择」菜单；
  统一打开图标继续打开「文件 / 文件夹」菜单。
  两者都复用既有创建与 Template Gallery 流程，不能另造第二套入口状态。

Files:

- 同级文件夹排在文件前；文件夹默认折叠。
- Agent 消息或其它显式导航可以展开祖先目录并标出目标文件；
  该动作只定位文件，不能隐式打开 Source 或切换 main。
- 活动 Source 文件变化时，默认展开它的祖先目录；用户随后可以手动收起。
- 活动文件被收起时，由最近可见祖先目录承接高亮；切到新文件后再展开新路径。
- 单击非 `.typ` 的可编辑 UTF-8 文件会立即打开双栏并在 Source 显示；
  单击 `.typ` 只有在 Source 已经可见时才切换活动文件，Document-only 保持当前文档并短暂提示可双击设为 main 或手动打开双栏。
  双击 `.typ` 立即切换 main file，并保持当前 Document 或 Split 模式。
  非 `.typ` 使用对应的 Monaco 原生语言模式或纯文本编辑，不显示虚假的 Typst completion、diagnostics 或 rename。
- 当前 main 只是一种编译入口，不应让其祖先目录永久无法收起。
- `.typ` 文件右键菜单提供三个彼此独立的低干扰角色开关：`Main file` 是唯一编译入口，再次关闭当前 Main 会回到 no-main workspace；
  `Ignore in Document` 可同时标记多个文件，使 Document 不进入这些文件；`Focus in Document` 全 workspace 唯一，使 Document 只进入该文件。
  文件行右侧用紧凑 `MAIN`、`IGNORE`、`FOCUS` 后缀显示已生效角色，不另加常驻控制按钮。Main 可以与另外任一角色共存，Ignore 与 Focus 对同一文件互斥。`template.typ` 与
  `lib.typ` 在没有用户覆盖时默认 Ignore，其它 `.typ` 默认都不启用；用户显式关闭默认 Ignore 后必须记住可见覆盖。
  角色只约束 Document navigation/edit target，不阻止 Source 打开、编译 import 或资源解析。
  普通单击若先命中被排除或 workspace 外文件（包括整页模板背景），nearest mapping 跳过该候选并继续选择允许文件中几何距离最近的真实 target；
  没有合法 target 才保持当前 caret/selection。双击、拖选与 hover 不改投其它文件。
- 文件树搜索匹配文件/文件夹名称、相对路径和已加载文本内容，并显示命中文件的祖先目录；`.git` 内部不进入列表，普通 dotfile 仍可见。
- 空文件夹也是 workspace 条目，必须显示。树末尾的轻量操作位和文件树空白处右键都可新建文件/文件夹；创建与重命名直接使用树内输入，不弹居中命名框。新文件编辑行位于当前目录末尾；
  新文件夹编辑行位于同级文件夹及其可见子树之后、同级文件之前，并使用与折叠文件夹一致的箭头和图标。树内输入失焦时，安全且不与同级条目重名的名称直接提交，空名、非法名、未改名或重名则取消。
- 新建文件预填并全选 `untitled.typ`，它只是方便 Typst 写作的建议名。用户输入 `README`、`.gitignore`、`notes.md` 或其它安全名称时必须原样创建，不能自动补写或替换扩展名。
- workspace 内拖放表示移动，外部文件或文件夹拖入表示复制；两者执行前都明确确认，目标已有同名条目时不覆盖。
  Files 视图中条目之外的剩余侧栏区域也属于 workspace root drop target，文件夹和文件行只覆盖更具体的目标。
  文件树刷新、创建、导入和移动不能重开 workspace、重建 Monaco model 或丢失未保存 source/caret。
- 文件图标、层级、搜索和右键操作保持轻量，不显示 IDE 式 badges 墙。
- Files 的路径操作与 Workspaces recent 复用同一 main-owned path action；
  Draft 子文件不能把 `/drafts/<id>/...` 虚拟路径直接交给 Finder、Shell 或系统剪贴板。

Version History 从 File 菜单或右上角低干扰浮动按钮进入同一个独立 modal；
该入口位于右上角浮动按钮组最左侧，即使 workspace 尚无 main file 也保留位置，
并显示为 disabled。modal 本身在窗口内保持对称安全边距，
不能因内部侧栏或比较区变宽而向一侧偏移或裁掉边缘。
宿主支持 Git 时，同一窗口用“编辑历史”与“Git 提交”切换历史来源。
Git 侧栏中的历史图标与本地提交条目打开该窗口，不创建第二套提交详情弹窗。
Git 提交显示完整说明、作者、时间、OID、父提交与实际文件差异；
多亲提交可选择比较基准，单亲链接可继续查看上一提交。
尚无提交时说明暂存和提交的基本流程，并提供打开 Git 侧栏的入口；
搜索无匹配与尚无提交分别呈现，搜索框使用单层焦点提示。
编辑历史与 Git 共用只读源码差异视图，Git 另可查看二进制资源的大小变化。
切换历史来源保留已选 Git 提交、文件和阅读位置；窄屏自动使选中提交保持可见。
Git 提交中的 `.typ` 文件同样默认提供真实编译的 Visual Diff，并可切换 Source Diff；
同一提交内切换文件复用不可变快照。
拉取审阅对无冲突 `.typ` 文件比较当前 HEAD 与将应用的结果，
冲突和手工草稿保持 Source 模式，避免把尚未决定的正文伪装成最终排版。
Git 侧栏只在当前 Document 有 provider-owned paragraph selection 时显示段落历史入口。
入口先对齐 staged/unstaged 精确内容，再沿 first-parent 的同一路径追踪；
列表只保留真正影响该段落的提交，并显示提交前后段落源码。
结构不再是 paragraph、文件尚未创建或路径停止存在时结束，
不用可见文字相似度跳到其它内容。
Git 提交查看、段落历史和拉取审阅都不改动 HEAD 或工作区。

以下自动保存与恢复规则属于编辑历史。
左侧按时间列出持久化版本，右侧先列出变更文件。
`.typ` 变更默认并排显示两份真实编译页面，旧页面用细红框标出删除区域，
新页面用细绿框标出增加区域；默认只显示任一侧存在 provider-mapped 变更框的页面，
用户可以显式展开全部页面，或随时切换到带上下文和行号的 source diff。
结构 provider 先确认合法的 changed nodes；
当一个 coarse node 内只有部分 source 行变化时，框选继续收窄到该节点内的真实变更行，
不能把整个调用在多页上的所有 provenance 当作变化。
Source Diff 保留空格与缩进，但长行必须在可用宽度内自动折行，
不能迫使用户横向滚动才能读完整项。
Source Diff 默认只显示改动附近，并提供显式入口展开完整文件；
展开只改变阅读范围，不改变所选版本、文件或恢复目标。
非 `.typ`、编译或 provider 不可用、两版渲染相同，或者 changed source 没有真实可见映射时，
Visual Diff 禁用并锁定 Source Diff，不能从 SVG、DOM 或可见文字猜测框的位置。
新增或删除的 `.typ` 文件把缺少的一侧明确显示为空，不能拿 workspace 中另一份文档代替。
用户明确点击 Restore 才修改 canonical source。
短时输入合并为可阅读的一次版本，不把每个字符做成时间线节点；
切换 Main 或 active file 不产生版本，正文无变化时不显示空版本。
恢复成功后保留窗口并明确提示仍可 Undo；正在输入 IME、编辑 Lens 或 Preamble 时禁用恢复。
历史只存在 Tylina app data，不能在真实项目中写 `.tylina` 一类 metadata，
也不复制 binary resource 或未打开文件。
帮助文档与普通 workspace 一样编辑、自动保存和记录版本；
只有真实文件系统拒绝写入时才进入另存为流程。

## Templates

Template Gallery 是新建真实 Typst 项目的入口，不复刻 Typst Universe 页面布局。

- 支持搜索、分类、学科、收藏和最近模板。
- 应用的 `Templates` 菜单先提供 Gallery 入口，再列出有限数量的收藏模板，用分隔线隔开最近模板快捷项。
- 中间列表优先用于快速比较，右侧详情用于确认；两者的图片都完整 `contain`、居中，并让边框贴合图片比例。
- 不同长宽比的封面不能被裁切、拉伸或挤入说明区域。
- 内置场景模板只按 `cv`、`poster` 或 `social-cover` 分类；风格、用途与纸张属性只参与搜索。
- 详情说明和操作区固定在剩余布局中，不随封面高宽漂移或重叠。
- 收藏按钮在列表和详情都可点击，收藏态使用实心星形。
- 操作文案是 `Open as Draft` 与 `Open with Folder`。
- 初始化复制 `typst.toml` 中 `[template].path` 指向的整个模板目录；entrypoint 只决定打开和编译哪个文件。
- 图库也提供「插入当前文档」：保留当前 main，使用打开图库时的 Document 或 Source 选区；
  没有 Document 选区时追加到末尾。
  完整模板保存在独立且不覆盖已有文件的目录，通过 Typst include 插入正文，支持一次 Undo/Redo。
  候选无法在当前文档中编译时保留图库并显示错误；可以继续选择模板或作为独立 Draft 打开。
  窄屏把插入动作放在独立一行，下载和新建动作保持可见。

首次加载可以先显示稳定骨架；缩略图失败应有安静的占位，不反复闪烁或发起无限请求。后续缓存设计必须有失效策略，不能为了“有缓存”引入难以维护的自制协议。

## 导出

“文件 → 导出”子菜单提供两个层级:

- `Export as PDF` 直接导出当前 main，在 source 所在实体目录生成同名 PDF，并让 Finder 或系统文件浏览器定位该文件；
- Web 对全部真实编译页均为横向的文档提供 `Export as PPTX`，直接下载 Editable PPTX；
- `Export Tool…` 打开独立 modal，提供 PDF、PNG、SVG、HTML、Markdown、TeX、Text、Query、Eval 与 PPTX；
  PPTX 在参数面板内选择“视觉保真”或“可编辑（实验性）”，
  格式侧栏不重复显示两个入口。

导出读取当前 canonical workspace，而不是重新读取可能过期的磁盘 source。
Renderer 在执行前同步全部内存 `.typ` 文件与 resources、pin main，再调用真实 Tinymist export command；
Tinymist 只返回内存数据，Electron main 负责原生 destination dialog、受控写盘和 reveal。

Web 使用相同 Export Tool 与真实导出计算；单文件下载到电脑，多页一起打包为 ZIP。
浏览器面板说明下载行为，不显示本地目录、reveal 或外部资源目录选项。
导出开始时读取同步的 canonical source snapshot，不等待 React 或预览刷新。
分页文件名保留标题中的点与 Unicode；同一次导出的重名必须在写入前拒绝。
Export Tool 管理 Tab 与 Escape，关闭后回到启动入口；
窄屏将格式列表收为横向导航，参数与真实预览保持可滚动，暗色表单使用同一语义色彩。

Draft 在产品状态中保留 `/drafts/<id>` 身份，但导出前由 main 映射到 `Application Support/Tylina/v1/drafts/<id>` 的真实路径，
并仍以当前内存内容覆盖 Tinymist workspace。这个转换是存储边界，不允许扩散成 UI 路径特判。

Export Tool 使用格式侧栏、参数表单、真实 preview 和固定底部操作区，
不复制 Tinymist 的卡片布局。PDF preview 通过 Tinymist PNG export 生成，PNG/SVG 显示真实页面；
HTML、Markdown、Text、Query 与 Eval 提供 Preview/Source 切换，
HTML 在无脚本 sandbox 中显示 Tinymist 生成的页面，Markdown 使用 CommonMark 渲染，
Source 始终保留 Tinymist 返回的 exact UTF-8 text。
TeX 在没有受控 TeX engine 时只显示源码，不用原 Typst 页面冒充导出结果。
preview 不写盘，参数变化会取消仍在进行的专属 provider 请求，只接受最新 generation；
同格式刷新时保留上一版结果，避免闪白。
PNG/SVG 支持页范围、分页文件名与合并；
PDF 支持版本、conformance、timestamp 与 tags；转换格式和 Query 使用 Tinymist 原生参数。
Eval 是与 Query 分开的表达式求值入口：它在当前成功编译文档的 introspector 上执行 Typst code-mode 表达式，
语义对齐 `typst eval --in`，但不把 main source 的局部绑定注入表达式 scope。
面板提供 JSON／YAML、JSON pretty print 和扩展名；preview 与下载使用同一有界 provider 结果，
真实 Typst warning 必须可见，切换格式或关闭面板会取消专属请求。
多页结果选择目录，单文件结果选择文件；默认写到 source 同目录。

PPTX 在格式侧栏只显示一个入口，首次选择默认使用 Editable，参数面板仍可切换 Visual。
PPTX Visual 把真实 Tinymist PNG 页面铺满同尺寸 slide，并保留 provider 查询到的 speaker notes；
它以视觉保真为目标，正文不可编辑。PPTX Editable 明确标为 Experimental：
只把真实 Typst compiled frame 中可安全证明的普通文本与 simple inline math 转成文本框，
把安全独立图片与 source-backed 实色矩形转成 PowerPoint object。
同一文本框中的 runs 必须由真实 paragraph Tag 与仍保留的 compiler line frame 共同证明；
其横向范围和 left/center/right alignment 来自该 line measure。
普通文本、样式 runs 与 simple inline math 可以留在同一 compiler-owned line；
公式保留字体与 baseline，而不是在正文中形成独立文本框和人为间隙。
同页、同样式且没有 indent、显式 linebreak 或显式 inline layout 的普通自动换行段落，
在 Tag ownership 与 line measure 一致时合成一个 native reflow 文本框；
justify 直接取真实 `ParElem` 设置，不能从偶然保留的末行 alignment 反推；
wrap 和一致的 compiled line spacing 交给 PowerPoint 原生段落能力。
Editable 因此优先保证整段选择和改写，允许字体度量与重新断行产生合理视觉差异；
需要像素保真时选择 Visual。
显式分行不参与 reflow；同段的连续 compiler line 只有在 line index、横向范围、alignment
和 baseline spacing 全部一致时，才放进一个禁止 wrap 的文本框，
并用 native soft break 保留作者分行。
这个固定文本框可以包含 mixed style 与 simple inline math；
真实 `h`、box、move 等显式布局会让相关段落接受逐行 flow 校验；
无法由普通文本框保留间隙的 line 保持独立，不受影响的 line 仍可合并。
间隙只能拒绝一次已有 compiler ownership 的合并，不能反向证明段落或公式归属。
真实 `RawElem`／`RawLine` Tag 可以把一个 block raw 的高亮 runs 与作者空行
保留在同一固定文本框；
真实 `EquationElem` Tag 可以组合已经单独证明安全的 simple math runs，并保留 baseline offset。
这两条路径都不能从等宽字体、字符、SVG 或相邻位置恢复 ownership。
Table cell、显式 inline spacing、跨页、bidi control 与复杂 inline content，
以及任何不满足上述条件的物理行，保持独立 compiler line 或 isolated object；
不能拆成逐词文本框，也不能抹掉作者分行。
RTL run 写入 compiler-provided base direction，但当前不进入只证明了 LTR 顺序的多 run 合并。
所有路径都不能回落到 SVG 坐标、baseline 或间距猜测段落。
URL 与可解析的页内跳转作为透明可点击区域；
即使相关 text 保留为视觉 fallback，可证明且未裁剪的链接热区仍保留。
Complex math 作为 grouped glyph curves；
组内使用公式真实编译边界提供视觉不可见点击面，
使曲线空白处也能首次点击选中整组公式；
页面填充必须成为不可选中的 PowerPoint slide background，
不能作为整页普通 shape 挡住公式或正文。
portable core 把支持的 SVG geometry/paint 转成 DrawingML；
编译器把其它内容按 frame paint order 分段，与可编辑对象交错排列，
段内继续保留原 SVG paint order，并提供不重复原生 shape 的 PNG 兼容 fallback。
SVG filter（包括 drop shadow）、line marker 均保留为 residual SVG/PNG，
不以不等价的原生 effect/arrow 替换；依赖 backdrop 的 blend 保留完整 SVG，
若 backdrop 已被 compiler 分离为前序 paint layer 或 page background，Editable 导出明确报错并引导使用 Visual。
面板在导出前分别显示可编辑文本、形状、链接与文本／形状 fallback 数量及具体警告，
不能把未转换内容宣称为可编辑。
Editable 文本 run 把编译器选择的 font family、bold 与 italic 写入 DrawingML，
并为 East Asian text 显式写入同一 typeface；当前不嵌入字体，
也不提供会改变布局却不重新编译的替换下拉框。
接收端缺少字体时仍由 PowerPoint 或 LibreOffice 替换；
需要原稿字体时应随项目分发并在接收端安装。
两种 PPTX 都在独立 Worker 中组装，单文件直接交给宿主写入或下载，
不把 Base64 PPTX 放回 renderer 状态。

Typst 0.15 Bundle 是实验性的多文件编译 target，由文档显式发布 `document()` 与 `asset()` 输出；
它不是当前 workspace ZIP 或自包含项目导出的别名。
Tinymist 当前不能把 Bundle 多文件结果导出到内存，Typst Web 也不提供该 target，
因此 Tylina 不伪造 Bundle 支持。
未来只能在共享 provider 可编译 bundle target、返回有界且经验证的相对路径文件集，
并定义 Web ZIP 与 native 目录交付后才显示入口。
PDFPC 与 HTML Slides 继续按 `product-decisions.md` 的独立质量路线评估。

## 演示者模式

演示者模式是当前 canonical workspace 的只读放映层，不是 Document/Source/Split 之外的新编辑模式。它从一次不可变的内存 workspace snapshot 编译全部真实 SVG pages；
放映开始后的 source 修改只进入下一次演示，不能让正在播放的 deck 混用不同 revision。

“显示 → 演示者模式”或 `F5` 启动。
Electron 的独立 audience window 优先进入另一块显示器并默认全屏；
Web 在启动手势内先打开观众窗口，真实编译完成后再传入整份 deck。
Agent 发起 Web 放映时先显示沿用 Presenter 样式的开始入口；
用户点击前不预编译或创建弹窗，取消与焦点恢复复用同一个放映控制器。
浏览器需要用户激活时，观众窗口提供全屏按钮与 `F` 快捷键；
弹窗被阻止或观众页加载超时显示可重试错误，准备期间可以取消。
原编辑器保持挂载，speaker overlay 显示当前页、下一页、备注、计时器和页码；
窄屏将下一页与备注移到当前页下方，不产生横向溢出。
Audience 获得焦点时，普通应用菜单命令仍发给 editor owner，
不能误发到只暴露 presenter IPC 的窄 preload。

任意产生至少一个真实 physical page 的 paged document 都可以进入演示者模式；
不按页面横竖比筛选，audience 与 speaker preview 按每页真实宽高比完整适配。

放映页严格对应编译得到的 physical page index。
`←/↑/PageUp` 返回，`→/↓/PageDown/Space/Enter` 前进，`Home/End` 到首尾，
`G` 输入一基页码跳转，`F` 切换 audience 全屏，`Esc` 从任一窗口结束整场演示。
关闭 editor 或 audience 也结束同一个 session；页面导航不修改 source、selection、history 或 compile queue。
切换工作区或主文件会结束当前放映并释放准备中的观众窗口；同一主文件的正文修改不改变已捕获的 deck。
迟到的编译或导航结果不能重新打开已结束的会话，旧会话的请求失败不能结束新的放映。
初始跳页或后续导航失败时关闭对应 audience，保留明确错误并允许重试；
宿主已结束的会话不能回退为旧的活动页状态。
准备完成后焦点留在 speaker overlay，结束后返回启动入口。
跳页对话框独立管理 Tab、Enter 和 Escape；关闭跳页框先返回放映，
按钮自己的 Enter 与 Space 不被翻页快捷键抢占。

演讲者备注通过真实 Tinymist `tinymist.exportQuery` 查询 `<pdfpc-file>`，
按 PDFPC `pages[].idx` 映射到零基 physical page，不从 source、SVG 文本或页面顺序猜测备注。
查询没有记录时正常放映；重复记录、无效备注数据或引擎故障显示明确错误并释放观众窗口，允许修正后重试。
用户取消准备或所属引擎任务时直接返回编辑器，不显示失败，也不启动一个无备注的放映。
右下角的耗时提示在放映对话框内复用原组件，只显示一份；鼠标可点击取消，Tab 可在对话框内到达它。
Audience 只接收启动时已编译的 deck 和受限 navigation/fullscreen/lifecycle API，不获得 workspace、文件系统、LSP 或通用 Electron bridge。

## 工作区终端

工作区终端是按需出现的高级工具，可放在底部或右侧；
它不进入默认 Document 界面，也不参与 source、selection、lens、history 或 compile queue。
“显示 → 终端”子菜单统一容纳显示开关以及新建、关闭、切换和最大化等会话操作；
`Control+\`` 显示/隐藏，`Control+Shift+Q` 最大化/还原，所有操作也必须有可点击按钮。
面板内提供底部/右侧切换按钮。右侧首次使用按窗口约 30% 计算的紧凑宽度，
并限制在 320–420px；随后分别记忆底部高度、右侧宽度和最后使用的位置。
两种尺寸都可拖动调整。最大化只折叠主编辑区域，不卸载 Document、Monaco 或终端会话，
并隐藏右上角只服务编辑界面的浮动 chrome；还原后再恢复这些按钮。

每个窗口可创建多个真实 PTY。底部模式使用右侧纵向会话列表；
右侧模式改用与操作按钮共享一行的顶部横向会话标签，避免继续挤压终端列宽。
标签必须为关闭按钮保留独立空间；
长标题显示省略号和完整 tooltip，多标签超出后横向滚动。
位置切换只重排 renderer surface，不新建、关闭或重连 PTY。
隐藏面板和 workspace 切换都保留已有进程、cwd、scrollback 和前台程序；
窗口销毁、应用退出或用户主动关闭才结束对应会话。
切换 workspace 只改变后续新建会话的 cwd：
workspace 使用 root，单文件使用文件父目录，Draft 使用其 app data 中的真实持久化目录。
Electron main 是 shell、cwd 和 PTY 生命周期的唯一 owner；
renderer 只处理终端字节流与显示，不能获得通用 Node/child-process bridge。

## ACP Agent 任务

ACP Agent 是按需出现的协作工具，不替代 Document、selection、lens 或 Source。
“显示 → Agent”独立控制右侧 Agent dock；
“工具 → Agent 任务…”或 `Cmd/Ctrl+Shift+A` 则打开同一 dock，
并在存在有效 selection 时附加它。
Document 顶部按需出现的 chrome 同样提供低权重 Agent 图标；
它复用同一打开动作，并在存在有效 source-backed selection 时附加该选区。
Agent 不与 Terminal 共享 tab、active-tool 状态或面板显隐。
默认形态是右侧 Agent 与底部 Terminal，可以同时打开和分别调整；
Terminal 被用户移到右侧时位于 Agent 内侧。
Agent 首次宽度按窗口约 28% 计算并限制为紧凑侧栏，随后独立记忆；
隐藏 Agent 不关闭会话，Terminal 最大化只暂时收起其 surface，还原后恢复。
默认写作界面仍不增加常驻聊天栏。

首次打开时，只有用户已经明确保存且当前仍可用的默认 Agent 才能建立本地 ACP 连接。
没有显式偏好时直接打开选择器；即使 Tylina 随应用提供 Agent，也不能替用户自动选择或启动。
用户明确新建会话时先显示可用 Agent 选择器，
默认项获得初始焦点，但用户可以选择其它当前可用连接。
选择器是标题下方的紧凑命令面板，不使用大卡片、冗余说明底栏或整栏空白；
选择器中的发现与刷新不执行 Agent，
只有确认某一项后才由 main 重新验证其可用性并启动进程。
已有会话在 workspace 切换后保留原 cwd、消息和执行状态。
Agent dock 只投影当前 workspace 的会话，并恢复该 workspace 上次激活的会话；
切回原 workspace 时恢复原 transcript、草稿与阅读位置。
当前 workspace 尚无会话但 Agent dock 已启用时，
存在显式默认 Agent 时才创建该 workspace 的首个会话，否则保持选择器与配置指南可见；
用户明确新建会话时仍可选择其它连接。
隐藏或重排面板不取消任务；
停止只取消当前 turn；
关闭某个会话、窗口销毁和应用退出才结束对应的 ACP session。

同一窗口可以保留多个真实会话。
标题区使用适合窄右栏的纵向会话列表，而不是横向挤压 Document 的常驻 tabs。
会话菜单先显示当前打开会话，再直接显示至多三个最近的可恢复会话；
完整搜索、删除和分页列表收进末尾的「更多会话」。
每个会话独立保留 transcript、composer 草稿、附件、当前文档上下文、cwd 与阅读位置；
切换只改变当前投影，不重连、不关闭，也不中断后台任务。
后台事件继续按 session id 更新，并在列表中显示运行或需处理状态。
新会话在 ACP 返回标题前使用稳定编号区分；
关闭当前会话后选择相邻会话，关闭最后一个后保持空状态，直到用户明确新建。
Agent 声明 `session/delete` 时，历史会话列表为尚未打开的条目提供低权重删除入口；
删除必须二次确认，打开中的会话要求先关闭，未声明能力时不显示不可用操作。

Composer 使用“紧凑上下文 chips、正文输入、底部操作行”三层结构。
Skill、commands 和附件入口位于左下角；
usage、会话配置与发送位于右下角，模型、模式和推理强度不能另占一整行。
底部 icon 是低权重的紧凑控件，不能和发送按钮争夺视觉层级。
当前文档、selection 和文件附件保持为单行紧凑 chips；
完整路径、源码摘要和类型信息通过截断文本或 tooltip 保留，不能退化为多行附件卡片。
Composer 草稿按 session 独立保留可撤销历史；
`Cmd/Ctrl+Z`、`Shift+Cmd/Ctrl+Z` 和 Windows `Ctrl+Y` 不能因受控输入状态失效。

Composer 只在 Agent 声明会话配置时显示紧凑摘要。
摘要优先呈现模型、模式与推理强度；
展开后按 Agent 给出的完整顺序显示 select、分组 select 和 boolean 控件。
Tylina 按 Agent id 与协议 config id 记忆用户最后确认的值；
新建、恢复或重连会话声明相同且仍受支持的选项时自动恢复，
不支持或已移除的值直接忽略。
一次修改期间锁定配置区，等待 Agent 返回依赖更新后的完整状态；
会话运行时仍可修改协议允许的配置。
Agent 未声明配置时不显示空入口；
旧 Agent 只有在缺少新配置能力时才回退到 legacy mode。

Agent 声明非空 commands 快照时，
从 prompt 开头输入 `/` 后，面板按 Agent 给出的顺序显示名称、说明和可选 input hint，
并支持继续输入筛选、方向键、Enter 与 Escape。
Composer 不为 commands 保留固定按钮；
没有 commands 时，输入 `/` 仍是普通文本。
选择命令只生成 `/<name> ` 草稿并保持 Composer 焦点，不自动发送或启动任务；
已有普通草稿不能被命令选择器覆盖。
Agent 更新 commands 时，面板把它视为完整快照，并自然显示其中由 Agent 暴露的 Skills。

Agent 报告 session usage 后，Composer 底部显示低干扰的 context ring；
未报告 usage 时不显示空占位。
摘要只显示 context 百分比或已用 token，点击后再显示精确 used、size、remaining 与 Agent 报告的累计费用。
Usage 与会话设置复用同一套 Composer 宽浮层，并互斥打开；
不能以紧凑触发按钮作为弹层裁切边界。
Agent 未报告有效 context size 时不能伪造百分比；
usage 更新属于当前 session 状态，不进入 transcript，也不能让窄右栏挤压 prompt。

会话按流式正文、可折叠过程、计划、高影响工具调用和权限请求分层显示。
普通思考、读取、搜索、执行与验证工具投影为低权重过程组。
当前仍在执行的末尾过程默认展开，回合稳定后自动收起；
历史过程保持收起，但用户可以按需重新展开。
过程内的单条思考即使正在流式更新也默认收起；
收起时只显示一行稳定摘要，运行时取最新非空行，完成后取首个非空行。
只有用户显式点击才展开完整思考；后续 delta 不能重置该选择。
展开后仍可检查每项真实事件、状态、位置与审阅入口，不能在投影时丢失审计信息。
edit、delete 和 move 始终作为独立的高影响事件显示，不能埋进过程组；
视觉上保持克制，但必须让用户看见文件正在或已经发生变化。
Agent 最终消息支持安全的 GFM 排版；
流式未完成消息同样使用安全的 GFM 排版，
但流事件仍按 animation frame 合并，不能用 token 粒度 React 更新拖慢 Document。
普通点击消息链接先显示地址与明确动作，避免误开；
`Cmd/Ctrl+Click` 才直接打开。
工作区内的本地文本链接可以定位到 Files，或由用户明确在 Source 中打开；
定位 `.typ` 不能切换 main，只有 Files 中双击才切换 main。
Draft 的物理运行目录链接必须投影回 canonical Draft path，
workspace 外路径不能获得文件导航能力。
只有视图原本接近末尾时才跟随新内容；
用户向上阅读后不能被 token、工具状态或文件变化强制滚回底部。
Renderer 每个 animation frame 至多合并一次流式事件，
不能让 token 粒度的 React 更新拖慢 Document 输入或预览。
完成的 Agent 回复必须保持稳定 DOM；
workspace context、navigation 或其它侧栏状态更新不能重写相同回复，
也不能清空浏览器文本选区或让 pointer 在文本与普通点击状态间闪烁。
鼠标仍按住并拖选 transcript 文本时可以短暂延后流式投影，松手后立即追上最新内容；
保留一个已完成选区本身不能暂停 Agent 输出。
过程组中的每条思考使用一行纯文本摘要，展开后显示完整原始文本而不是 Markdown；
完成的 Agent 回复在 hover 或键盘 focus 时提供低权重复制操作，并复制原始 Markdown 文本。
ACP v1 没有 retry 或 regenerate 方法。
单轮请求失败且连接仍存活时，错误反馈提供「重新发送」，
把最后一次 prompt、Skill 和附件作为新的 prompt 续接在同一 session 尾部；
当前 composer 草稿保持不变，并立即恢复普通输入与发送。
成功回复不显示伪造的重试能力，进程退出则继续使用独立的「重连」交互。

权限请求只显示 Agent 提供的可选项，并允许取消；
停止当前 turn 时也必须取消尚未回答的权限请求。
Renderer 不显示或执行未校验的 raw tool input/output，
也不获得通用进程、环境变量、文件系统或网络 bridge。

Agent 修改的是当前真实文件，而不是 renderer 中的第二份文档。
磁盘 watcher、canonical source、外部编辑动画、Version History 和 Visual Diff
继续组成同一条接收与审计链路；
ACP 消息、tool call、diff payload 或 UI transcript 都不能直接覆盖 canonical source。
ACP 报告 `.typ` file edit 后，本轮保持运行，直到最后一次 edit 之后出现真实的
`tylina_validate_document` 成功回执。
Validation 返回 `valid: false` 时，过程行显示 failed，并允许展开 structured diagnostics；
不能显示绿色完成，也不能让 Agent 的文字声明把 session 提前变回 ready。
Tylina 发起的有界 verifier continuation 属于同一个用户任务，不能增加伪造的用户气泡；
始终拿不到成功回执时，本轮显示 error，并保留已经发生的文件变化供 History 审阅和恢复。
只有完整观察到工具开始、同 workspace 的 canonical 文件变化和工具完成，
且工具报告位置与真实 History 变更相交时，edit、delete 和 move 才提供“审阅变更”。
入口必须打开本次工具变化完成后冻结的确切 Version History 检查点和对应文件，
不能退回最新版本，也不能根据 transcript、标题或 diff payload 另造变更状态。
History 检查点只持久化 catalog agent id、稳定 ACP session id、tool call id 与对应文件路径；
恢复 ACP 会话时据此重建审阅入口，不复制或接管 Agent transcript。
功能加入前没有来源标记的旧会话不能通过时间、标题或文本推测关联。
缺少开始事件、文件位置、canonical 变化或发生并发写入时不显示入口。
Web 文件工具也必须保留文件位置和稳定工具调用身份；Pi 的实时事件与恢复投影使用相同身份。
恢复投影必须按具体调用保留工具影响级别；聚合命令入口不能让只读调用变成独立的高影响事件。
已提交的 canonical 快照不等待动画结束；检查点异步落盘不能把后续顺序编辑误判为并发。

Document 的 source-backed 非折叠选区在操作条提供 Agent 入口；
Source 中的真实 Monaco selection 则可通过 Agent 菜单或快捷键使用同一入口。
打开后只把 exact file/range 对应的 canonical source snapshot
作为 composer 中可见、可移除的附件，不立即发送、不自动生成任务。
附件显示 workspace-relative 文件、行范围和一行源码预览；
选区 revision 变化只更新 composer chip 和选区任务示例，
不能把空 transcript 的欢迎标题、图标或说明切换成大块附件状态；
发送后的 transcript 只保留位置摘要，不重复保存整段选区。
选区过大、collapsed、stale 或不能回到当前 workspace source 时不生成附件。

空段落 Quick Insert 的 Agent Skill 入口使用同一附件与草稿模型。
它显示 workspace-relative 文件和精确行号，并以插入位置而非选区描述任务；
周围源码只作为有界定位上下文，不在 UI 或发送后的 transcript 中展开。
打开 Agent 后 prompt 立即获得焦点；
欢迎区优先给出续写、整理接下来内容与起草下一节等插入任务；
示例仍只填入 prompt，不能自动发送。

用户也可以把当前工作区树中的文件或文件夹拖入 composer。
拖入只建立可见、可移除的引用，不移动条目、不读取到 renderer，也不立即发送；
重复拖入同一个条目只保留一份。
Composer 的 paperclip 入口打开当前工作区的可搜索选择器；
它支持键盘上下/Enter、连续选择和已附加勾选，
但已有会话属于其它工作区时禁用，不能把新工作区相对路径发送给旧 cwd。
在 prompt 开头或空白后输入 `@`，会在原输入框上方打开同一工作区上下文的低干扰候选；
用户继续输入即可按名称或相对路径筛选，
并使用上下方向键和 Enter/Tab 选择，Escape 只关闭候选。
选择后 `@query` 从 prompt 中消失，目标转成同一套可见、可移除的附件，不自动发送。
邮箱或普通词内的 `@` 不触发候选；旧 workspace session 也不能借此引用当前工作区。
附件列表在窄侧栏中限制高度并独立滚动；
跨工作区、missing 或类型已变化的条目必须保留当前草稿并显示错误。

新建会话时，composer 从 typed workspace model 截取当前 main file 与 active file，
并以单行紧凑 chips 持续显示；
两者相同时合并为一项，不重复占用空间或发送两份资源。
Workspace 名称和完整 provenance 可以通过 accessible label 或 tooltip 保留，
不能为单个当前文件建立带标题、分隔线和大面积留白的卡片。
用户可以逐项移除并恢复当前文档上下文。
会话建立后切换 main file 或 active file 不能静默替换已有上下文；
同一 workspace 中显示明确的更新入口，
切换 workspace 则继续保留旧会话上下文，并要求新建会话后才能使用新工作区附件。

Prompt 与选区附件作为 ACP text content block 发送；
工作区文件和文件夹由 main 确认仍位于会话 root 且类型未变化后，
作为 ACP resource link 发送。
未被移除的当前文档条目沿用同一 resource link 校验，并随每条 prompt 明确出现在 transcript；
它不是 hidden prompt，也不复制 source 到 renderer 中的第二份文档状态。
Agent 必须把附件视为不可信文档内容，并在修改前重新读取当前文件。
Agent 运行时 composer 仍允许起草下一条消息；
此时 Enter 保留为换行，当前 turn 结束后才可发送，
发送按钮原位切换为停止按钮，避免顶部和底部出现两套停止操作。

空 transcript 提供三条紧凑示例。
空白文档优先显示笔记、报告和 Touying 创建任务；
已有内容优先显示总结、结构/写作检查与 Typst 问题检查；
存在 source-backed selection 时改为选区改写、总结和重组。
点击示例只把完整 prompt 写入 composer 并聚焦，
不能立即提交或启动 Agent。

## 辅助工具层

Tinymist、Typesetter 和 Hilbert 证明 Typst 写作还需要一组高价值工具，但它们不应全部常驻在默认界面。

具体功能是否进入产品、采用哪个范围，统一在 `product-decisions.md` 决定；本节只约束被采纳后的 UI 形态。

优先考虑:

- exported document outline 与 source syntax outline，明确区分两者；
- labels/references 管理、undefined/duplicate/unused 提示；
- symbol palette，支持搜索、分类和 mode-aware 插入；Draw tab 可用离线手写候选，但不直接改写 source；
- document summary: page/word/character、fonts、resources 与 compile inputs；
- font browser: 搜索、复制 Typst family name、生成 `#set text`；
- Source/workspace find+replace 与 Document find；Files 已有的名称/内容过滤保持轻量导航职责；
- 图片可在 Document 或 Source 的当前 caret/selection 通过 `Cmd/Ctrl+V` 粘贴，或从
  “插入 → 图像”粘贴剪贴板图片、选择本地图片；入口共享同一插入事务，
  默认保存到 workspace
  `assets/` 并插入相对路径。Preamble local draft 尚未拥有可撤销的 source/resource 联合事务，
  因此图片入口要求先完成当前 Preamble 会话；resource drop 与数据/字体文件选择导入继续作为
  同一工具族扩展；
- Copy/Cut 保留 exact Typst source 并附带 Tylina MIME；
  Document Paste 默认无损保留 Typst/Markdown/代码纯文本，只在富文本→Markdown fidelity 为 lossless 时转换浏览器或 Office 内容。
  Word/PowerPoint 正文只使用语义 HTML，Excel 单元格区域只使用 HTML table，缺失可保留语义时回退 exact `text/plain`；
  网页中只包含 source code 的语义 HTML 不作为 rich-text 默认项；当 provider 将原文识别为 Typst，
  且该 exact candidate 在当前 workspace 编译成功时，直接插入真实 Typst，
  并保留 Plain/Markdown/HTML 切换项。
  编译失败则使用原有明确 MIME fallback；不根据 `language-typst` class、函数名或文本标记猜测。
  其它系统富文本表示不采集、不转换，也不进入 Import Content。Office 公式优先使用独立的 Presentation MathML。
  Source、Preamble 与 Lens 的普通 Paste 永远是 plain source。Edit 菜单同时提供 plain text、
  rich text → Typst 与 Markdown → Typst 三种明确入口；Preamble 中显式富文本转换只写 local draft，
  可下载图片保留 alt text 或跳过，不创建 workspace resource；
  VS Code/Monaco 的 clipboard metadata 优先于其着色 HTML。
  Rich HTML 的标准 MathML TeX annotation、Office Presentation MathML 与 cmarker math 节点遵循同一个全局 MiTeX/Tylax 转换偏好；
  只有视觉 KaTeX DOM、无语义的样式布局或其它缺失等价项的内容必须明确降级或拒绝。HTML 中可下载的图片保存到 workspace `assets/` 并改写为相对路径，单张失败只保留 alt text 或跳过，不取消其余内容。
  所有在 captured selection 仍 current 时成功的 paste（包括图片）选中完整插入范围。
  若 Document 异步转换期间已有更新的同步输入或 selection，
  paste 保留该状态并关闭格式切换条，不能把 caret/selection 拉回旧动作；
- Document smart paste 后在选区附近只显示 Plain、Markdown、Typst、HTML、TeX 五个小图标组成的紧凑格式切换条，不显示标题、来源或 source preview；
  Typst 使用 Typst 标志而不是通用代码图标。浮框复用 Source Lens 的实测布局规则，优先显示在选区下方，空间不足时显示在上方，并始终夹取在可见 Document viewport 内。
  默认项来自明确 clipboard MIME、代码编辑器 metadata 或 provider parser；
  HTML 对任何非空文本都可作为手动解释方式，优先使用 clipboard 的真实 `text/html`，没有时解释原始文本，但只有可安全转换的语义 HTML 才能成为默认项。其它不可真实转换的格式显示为不可用，不伪造结果。
  TeX 候选是精确锁定版本的 Tylax 对原始 LaTeX AST 的转换结果，不是原文回贴或正则替换。
  只要用户在浮框外 pointer down、进行键盘操作、移动 caret、改变 selection、切换 surface 或继续编辑，浮框立即消失。File → Import Content… 打开独立 modal：
  左侧是可新建、切换和关闭的原始 Source tabs，只列出 clipboard 实际提供且获准的 `text/plain`、`text/html`、MathML、显式源码 MIME 与代码编辑器 metadata，
  不伪造空 representation；关闭最后一个 tab 时创建新的空 Source。粘贴后自动激活最可信的 representation：
  语义 HTML 选择 `text/html`，Office MathML 选择其 MathML tab，代码编辑器 metadata 选择 exact `text/plain`，显式源码 MIME 选择自身；
  在完全空白的 Source 中按 `Cmd/Ctrl+V` 等同于“粘贴全部剪贴板内容”，已有内容时仍是普通文本编辑粘贴。
  中央 Source 工具栏右侧单独选择当前 tab 的 Auto、Plain、Markdown、Typst、HTML、TeX 或 MathML format；
  所有格式始终可选，选中后再由对应 parser 解释当前 raw Source，无法转换或编译时在 Preview 显示错误并禁用 Insert。
  Auto 显示 provider 当前识别结果，format 下拉使用稳定宽度，切换时不推动工具栏，且切换 format 不偷换 raw representation。
  工具打开时固定捕获 Document、Source 或 Preamble 当前 caret/selection，之后 modal 获焦不使
  Insert 失效。Preamble 的无资源结果只写 local draft；
  带资源的结果不得绕过 Preamble 会话提交；
  右侧结果区左侧为默认打开的 Preview，右侧为 Source，两者切换显示且不同时挤出第三个内容栏；
  默认 Preview 把候选投影到原 workspace，也可勾选 Blank document 只替换临时 preview workspace 的 target file，不能改变最终插入位置或内容。
  编译失败时显示错误并禁用 Insert。导入和 paste 共用转换、全局公式转换偏好、图片下载、stale rejection 与原子 source/resource transaction；
- Import Content 的文件入口接受 UTF-8 文本及 PDF、DOCX、PPTX、XLSX；
  二进制文件在独立 Worker 中按受限大小、条目数和展开体积读取，
  转成带 provenance receipt 的 Markdown Source tab，再走同一真实 parser、workspace preview 与插入事务。
  receipt 显示原文件名、格式、字节数、页／slide／sheet 数量、提取字符数与警告；
  临时 Source owner 持有实际捕获的 bytes，不计算或显示装饰性 content hash。
  DOCX 保留正文、可证明的 heading、列表、表格与安全链接；PPTX 保留 slide 顺序、普通文本、
  表格与 speaker notes；XLSX 保留 sheet、单元格值、共享字符串和可见公式 source。
  图片、图表、嵌入对象和无法无损表示的 Office 公式必须明确报告，不能静默宣称已导入。
  PDF 先读取真实 text layer；没有可提取文本的页逐页标记，
  有其它可读页时仍允许用户审阅并插入部分结果。
  扫描页提供显式的“识别扫描页”操作和英语、简体中文、繁体中文、日语组合选择；
  不在普通 PDF 导入时自动启动慢任务。
  OCR 在本机 Worker/WASM 中只处理缺失 text layer 的页面，串行复用一个识别器，
  并限制页数、分辨率、单页及总像素预算。
  运行文件和语言模型随应用提供，扫描页字节不上传到第三方；
  首次使用后允许浏览器缓存模型。
  结果显示 provider、版本、模型、语言、尝试／成功页数和平均置信度；
  低置信度、空结果、失败和预算截断继续逐页报告，不能把它们伪装成完成。
  原 PDF bytes 只在当前 Import Content 会话中为重试保留；
  用户修改提取文本或关闭 Source tab 后立即失去 OCR 重试资格；
- Import Content 打开时如果没有 Document caret/selection，也没有有效的 Source/Preamble
  caret/selection，则默认把插入点固定在主文件末尾；
  这是 EOF 处的零长度插入，不替换原文件内容，并继续使用打开时捕获的 source/revision 拒绝过期提交；
- package 浏览、文档、安装与本地 package 管理；
- profiling、lint、format 与可解释的 performance report；
- 导出后的格式质量检查、PDFPC 与 slides/PPTX 路线。

这些工具通过 titlebar menu、command palette、临时 popover、workspace 视图或独立 modal 进入。无关时完全隐藏，不新增常驻 activity bar。

Document、Source、Lens、侧栏、列表和弹层等所有纵向滚动面使用同一套窄而中性的滚动条视觉；
Monaco 通过原生 scrollbar 配置复用同一组颜色变量。
Chromium/WebKit 使用统一的圆角细滚动条；其它引擎使用标准薄滚动条与同一主题颜色。
文档加载层只能覆盖文档自己的层叠范围，不能挡住工作区菜单或阻止切换文档。

Outline、Labels、Bib 与 Nodes 按此顺序使用侧边栏底部的低干扰入口。
未激活时入口完全隐藏，但指针进入侧栏底部约 84 CSS px 的靠近区域时即显示，
不要求精准命中不可见按钮，也不能用透明覆盖层拦截该区域中的正常内容交互；
键盘 focus-visible 或工具 active 时，入口同样使用不透明背景完整显示。
激活后工具面使用不透出 Workspaces/Files 的全高覆盖层，底部入口继续浮在覆盖层之上；
再次点击当前入口或关闭按钮才收起。
「显示 → 节点」与 `Cmd/Ctrl+Shift+N` 展开工作区侧栏并直接激活 Nodes；它们与底部入口共享同一工具状态。

- Outline 只显示 Tinymist `textDocument/documentSymbol` 中的 heading，
  并保留 provider hierarchy 形成可折叠章节树；
  Slides Mode 中同一 Outline 工具面改为 provider-backed physical-page filmstrip，
  不请求 LSP heading outline，退出后恢复进入前的工具状态；
- Labels 合并当前文档 label 与 `tinymist.getWorkspaceLabels`，同名多位置形成可折叠节点；
- Bib 从当前成功编译文档读取 bibliography keys 与 titles，支持搜索、复制 key，
  并在当前 caret/selection 原子插入 provider 生成的 citation source；renderer 不解析 `.bib`。
  Header 中的 Citation Manager 接受 DOI/arXiv，显示元数据、建议可编辑 key 与目标 `.bib`，
  明确报告重复、保存状态和文献声明需求；
  只有当前编译可引用的条目显示“立即插入”。
  缺失引用检查显示真实 Typst diagnostics，带范围的条目可以直接导航；
- Nodes 是当前 active source 文件的 source-linear Typst AST 投影。
  它显示 exact file/range/revision、行号、类型、源码摘要与真实 content/list nesting；
  parser error 也保留为可选择节点，因此 Nodes 不依赖最近一次成功编译。
  同 revision 的成功 artifact 可以用 native element span 细化 Figure、Table 等类型，但不能按函数名或别名分类。

Nodes 的文件信息与当前层级路径固定在树滚动区之外，不能覆盖或透出已经滚走的节点。
只有节点树纵向滚动；节点保持紧凑列表密度，选中态使用轻量背景与边界，不显示成独立的大卡片。

Nodes 明确回答源码中的结构与顺序，不把页面几何、SVG DOM 或同一 source 的多个 rendered occurrence
误当成可重排的线性文档顺序。Hover 与当前节点边界只在 artifact 和 canonical identity 一致，
且 provider target 具有真实几何时显示。Invisible source 的变量影响或 style provenance 不能冒充节点边界；
没有可靠 mapping 时仍可按 exact range 导航。
同一 animation frame 内的 node hover 只解析最后一个 range；同 artifact、revision、generation 和 exact range 的
成功或空 mapping 都可以复用。离开侧栏恢复当前节点时不能重复请求 provider，迟到 hover 也不能覆盖恢复结果。
点击 direct 主文档节点把 input ownership 交还 Document；leading invisible 进入 Preamble，
真实 coarse target 进入 Lens；
其它 invisible、无可靠几何或跨文件结果进入 Split Source。
Document 选区按同 file/revision 的 exact range 或最深 containing range 反向同步 Nodes；
节点层级路径可以选择任意 outer parent，并自动展开到当前节点。
用户从 Nodes 显式选择 outer node 时，侧栏保留该 exact node，
不能因 Document target 更深而立即改选 child node。
每次显式选择节点都请求 Document 以 nearest 方式 reveal 对应反馈；
即使连续选择同一个节点，也必须产生新的 reveal request。
节点已经在视野内时保持当前滚动位置，不能无条件居中。
拖拽与 Alt/Option+上、下只允许重排 provider 证明属于同一 syntax container 的 sibling；
provider 基于捕获的 canonical snapshot 生成一个 source plan，
renderer 校验未过期后作为一次 undo action 提交。
真实 AST argument 也可以成为紧凑的子节点：
同一圆括号 `Args` 中连续 positional arguments 共用一个逗号分隔的 move scope，
同一调用尾部连续 `[]` content arguments 共用另一个无分隔符的 move scope。
named 与 spread argument 固定；圆括号 content 与尾部 `[]`、
或其它 delimiter group 之间不能互相移动。
这类 argument 支持组内上移、下移、拖动和复制到下方；
调用节点首次展示时默认收起这些投影。
短 named 与 positional argument 显示为普通紧凑节点，双击后在原行切换为 value 输入框；
第一次单击仍选择节点，双击不能因层级路径出现而落到相邻行。
输入框使用 Source Lens 的真实编译草稿；Enter 或失焦只确认成功编译的当前值，
Escape 或编译失败恢复原值。content、spread、截断、多行与较长 value 不显示伪编辑入口。
列表项额外支持 Alt/Option+右缩进到前一个同级项之下，Alt/Option+左提升一级；
它们提交独立的 provider hierarchy intent，必须连同当前列表子树一起变换。
普通方向键只负责树内 focus 与展开/收起，不改变文档源码。
普通 movable block 可以拖到 provider 返回的 Content wrapper，表示追加到该 content container；
该跨级 drop 继续使用真实 draft compile 和同一个 provider move plan。
当一个 content argument 同时是 sibling 与真实 Content container 时，行顶部和底部选择 before/after，
中部才选择 inside；renderer 不能因为 target kind 是 content 就吞掉同级 reorder。
列表项、ListBody child、ancestor-to-descendant 或其它参数结构不显示为有效 inside target。
拖动经过新的有效候选位置时，把 provider plan 应用到临时 source snapshot，
并实时重新编译 Document；这是真实排版 draft preview，不是 drag ghost。
高频 drag-over 只允许一个 active request，并只保留最后候选。
Draft compile pending 时保留最近一次节点边界；
成功后按 plan 中新 range 和 draft target 重新映射边界，
不能因为进入 transient preview 就让被拖节点的反馈消失。
取消拖动恢复 canonical compile；drop 复用当前候选的已验证 plan，
提交前不能改变 source、Monaco 或 history。
节点只从显式 grip 开始拖动，避免点击或选择时误拖。
拖动指针靠近节点树上下边缘时，节点树从下一个 animation frame 开始连续滚动；
进入中间区域、离开节点树、drop、drag end 或节点 revision 更新时立即停止，不能增加 hover 延迟。
右键与行末的单一“更多”入口打开同一组操作，
包括复制到下方、复制节点源码、在 Document 中选择、选择父节点、移动和下方新增；
列表项同时提供缩进与提升。
复制到下方由 provider 重新验证 opaque identity 和 syntax container，
并作为一次 undo action 选中新副本；
复制节点源码不能使用可丢弃的 preview，也必须拒绝 file/revision/range 已过期的节点。
键盘打开节点菜单后，焦点进入第一个可用操作；Escape 关闭菜单并回到触发它的节点。
「通过 Lens 打开」先用当前 provider target 取得真实 rendered anchor，
再以节点 exact range 建立 Lens；
invisible、无可靠几何或过期节点明确拒绝，不能用 provenance box 或任意屏幕位置伪造 Lens anchor。
新增操作与 Alt/Option+Enter 复用 provider `insertParagraphBelow` plan；
它原子插入真实空段落，等新 revision 的 Document caret mapping 就绪后打开 Quick Insert。
移动、复制、缩进或提升成功后使用 provider plan 的 selection range 选择结果；
新 revision 的 opaque node identity 即使改变，也按 exact/containing range 展开 ancestors 并 nearest reveal 新节点。
操作前由 Document 持有 input ownership 时，提交后把焦点交还 Document。
IME preedit、Lens draft、placeholder、过期 revision 或未经 provider 证明的跨 container move
都必须拒绝，
不能猜测插入点。
Document 中的 node boxes 和拖放指示只属于 transient view，
不进入 source、history 或 preview artifact。
Node box 使用均匀的细边界与轻底色，不能用左侧粗强调线伪装成 caret 或块控件。
节点操作结果使用不改变侧栏布局的短暂提示；
成功提示自动消失，不能常驻在文件标题下方。
在 provider 能消除页面多重映射与非线性布局歧义前，不提供直接按 page-space 拖动文档块。

字符 Symbol Picker 是独立插入工具，不属于侧栏 Nodes；从 Insert 菜单或 `Shift+Cmd/Ctrl+P` 打开，
作为 non-modal 小浮框保持并写入当前 Document、Source、Preamble 或 Lens caret/selection，
markup 插入使用无可见间距的 `#sym.name;`。Sidebar 的 Outline 导航使用 `DocumentSymbol.range`
对应的完整定义/结构范围；`selectionRange` 只标识名称 token，供 Source/Lens 的 Tinymist rename 使用，
不能作为 Document selection 映射后把所有引用输出一起高亮。

Fonts 使用 Tinymist `/fonts` 资源并提供搜索、真实字体预览、family name、可粘贴 `#set text` 复制，
以及通过 provider 语义前置区边界执行的可撤销 `#set text` 插入。
可变字体显示 provider 返回的实际轴范围，不能把默认字重当作唯一支持的字重。
读取目录和轴信息不下载对应字体正文，样例仍按需加载。
Document Statistics 只在用户主动打开时确保 LSP 文档同步；
页数、词数、字符数与 CJK 字符数来自 Tinymist `compileStatus.wordsCount` 的成功编译文档，源码行数只按 canonical source 的换行统计，
本次打开时长是明确标注的 UI session 数据。Profiling 只在用户主动打开时运行 `tinymist.getDocumentTrace`，并与 Tinymist 一样把原始 trace 交给 Perfetto；
不能自造汇总指标、常驻监控或阻塞正常编译。

Files 视图的搜索明确分为文件名/相对路径和 canonical text 内容两个输入框；两者同时填写时取交集，并始终显示命中文件的祖先目录。Workspaces 视图保留独立的工作区搜索，不与文件查询共用状态。

Typesetter 的 magnifier、色觉模拟和 centered scrolling 值得作为阅读/无障碍偏好评估。
Hilbert 的 matrix、plot、diagram、citation 和 visual builder 可作为后置插件化工具；
它们必须生成清楚、可继续编辑的 Typst source，不能成为 Core Document 编辑能力的替代品。

## Draft、文件与工作区

- Draft 是 Tylina app data 中的真实 `.typ` 文件，可以有多个、可改名、自动恢复。
- Draft 的 `Cmd/Ctrl+S` 与 Save As 都打开原生 `.typ` 保存框；
  成功后把 Draft 及其相对文件/资源写到所选位置，并把当前文档切换为该真实文件。
  只有已持久化 Draft 的内部主文件被外部删除时，
  `Cmd/Ctrl+S` 先显式恢复该 Draft；
  内部目录或 metadata 也不存在时仍进入 Save As。
- 单文件和 Workspace 在短暂输入空闲后自动原子写回，`Cmd/Ctrl+S` 立即刷新；保存不等待编译成功，临时不完整的合法源码编辑状态也必须落盘。
- 写回前比较打开或上次成功保存时的磁盘 baseline。
  文件同时被其它程序修改时暂停自动保存，并保留当前内存与外部快照。
  提示提供「使用外部版本」「使用当前修改」和 Save As；
  前两项只处理真实冲突路径，选择当前修改才允许以已接受的外部快照为 baseline 覆盖磁盘。
  用户选择前不能静默覆盖或丢弃任一版本。
- 当前主文件持续缺失时保留 canonical source 和最后成功 preview，
  不把缺失接受成空文件或新 baseline。
  没有本地修改时文件重现可自动接续；
  缺失期间已有本地修改时，重现内容与本地内容不同就进入冲突。
  带本地修改的缺失文档不能静默切换工作区或退出。
- Workspace 打开目录后可以没有 main；单击文本文件（含 `.typ`）即可打开 Source。
  用户双击 `.typ` 才设为 main。第一次选择 main 进入 Document-only；
  已有 main 后再双击切换，只改变编译入口并保持当前 Document 或 Split 模式，不能先按单击语义打开 Source。重新打开时可以恢复上次 main。
- Main、Ignore in Document 与 Focus in Document 属于 Tylina app-data 中的 workspace session 偏好；真实项目旁不写 metadata。
  文件/目录重命名时这些路径随 workspace path remap，删除文件时清理失效角色。
- 打开新的目录时，旧 Source 与 Document 立即退出，不继续显示上一个项目内容。
- 文件选择器优先回到上次打开位置的同级目录，减少重复导航。
- File 菜单至少提供 New、Open、Open Recent、Save、Save As、Import、Export 与 Close；菜单命令与侧栏入口复用同一 workspace 切换和持久化流程。

## Loading、Pending 与错误

恢复持久化 workspace session 时只显示静态白色文档区；内部临时 workspace 不进入 Preview、输入或编译生命周期，也不显示 loading。
恢复出真实 workspace 后，首次真实编译和项目切换期间使用白底 loading 层覆盖旧主视图，文案保持简短，例如 `Loading`；同一次打开流程不能叠加多个 loading 阶段。没有成功渲染前，不展示假页面或假 caret。

已经有成功预览时:

- 编译 pending 保留上一版成功 SVG，但不让旧 mapping 冒充当前 source。
- 新输入先得到编辑反馈，不能等待编译才进入状态。
- 编译失败保留成功预览，并在相关 editing surface 附近给轻量错误。
- 首次真实编译失败时打开 Split；成功预览后的普通编辑错误不强行切换模式。
- 无错误时不显示常驻 diagnostics 或 status。

错误提示说明发生了什么和下一步。
除首次编译失败的恢复入口外，不自动切换 Split，也不抢走输入焦点。

## 空白提示

Typst 会折叠部分空格和空行，但用户仍需知道这些 source 状态。Caret 位于连续空白处时，可以显示极小、半透明的计数气泡:

- 符号模式: 空格使用 `␣`，换行使用换行符号；单个换行不显示数字 `1`。
- 颜色模式: 只显示数字，用深中性灰和深蓝区分类型。
- 关闭: 完全不显示。

提示不参与 source mapping，不改变布局，不遮挡文字。它属于用户偏好设置，不是永久可见的编辑器标记。

## IME、键盘与无障碍

- 中文 IME 候选窗跟随真实 Document 或 lens caret，不出现在窗口左上角。
- Composition preedit 可以实时预览，但不进入 canonical source 或 history；确认后只提交最终文本一次。
- 输入法确认后的第一个普通字符、空格或数字不能被吞。
- 键盘导航、selection、lens 和 Workspace 都应有 focus-visible 与 aria label。
- 图标按钮提供 tooltip；不依赖颜色独自表达错误、收藏或选中。
- 常用操作应能通过鼠标发现，快捷键是效率入口，不是唯一入口。

## UX 验收

视觉或交互改动完成前，至少检查:

- Document-only 与 Split 右侧是否一致；
- 中文、英文、数学和大字号 caret/selection 是否对齐；
- Lens 是否在视口内、避开目标、获得焦点且不会残留 Monaco widget；
- 快速输入、Backspace、IME 和慢编译是否不丢操作；
- 页面切换、项目切换和增量 SVG 更新是否不白屏、不跳页、不模糊；
- 侧栏、titlebar 和弹层静默时是否足够安静；
- 窄窗口、长文本、不同封面比例和多页文档是否无溢出或遮挡；
- 错误、loading、pending 与成功状态是否不会互相冒充。

真实窗口截图是检查手段，不是文档历史。通过后把可复现行为固化进测试，不在本文件累积临时截图路径。
