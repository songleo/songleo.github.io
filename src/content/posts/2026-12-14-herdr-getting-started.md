---
title: "从零开始使用 herdr：在一个终端里管理两个编程助手"
description: "从打开终端分屏开始，用待办筛选练习实现、只读复核和结果交接，弄清 herdr 如何管理会话以及 agent 可以怎样通信。"
pubDatetime: 2026-12-14T19:50:00+08:00
tags: ["ai", "工具", "学习笔记", "最佳实践"]
draft: true
---

开两个编程助手并不难。难的是跑了一会儿之后，你还知道谁在改代码、谁在等你批准，以及谁的「完成」有测试证据。

herdr 可以把多个终端放进同一个界面，每个窗格跑一份自己的命令或编程助手。本文使用 **终端版 herdr（tui）**，不混用桌面版的快捷键。先用一个普通终端看懂分屏和会话保留，再用两个助手做一次交接。

## 1 herdr 管会话，agent 做任务

| 组成 | 可以怎样理解 |
| --- | --- |
| herdr | 管理窗格、连接和助手状态的终端工具 |
| 窗格 | 界面里一块独立终端，可运行 PowerShell、bash 或一个助手 |
| omp、codex 等 | 你在窗格里启动的编程助手；需要单独安装和配置 |
| 任务书和测试 | 你用来划分工作并检查结果的依据 |

herdr 自己不提供模型账号，也不会看到有两个助手就自动派活。它提供了终端和通信接口；你可以手动交接，也可以显式安排一个助手通过接口给另一个发送提示词。第一次先手动做，出问题时容易分清是哪一环。

## 2 安装，先不登录模型也能练

按[终端版安装文档](https://herdr.dev/tui/docs/install/)选择系统和安装方式。macos 如果已有 Homebrew，可以运行：

```bash
brew install herdr
herdr --version
```

windows 和 linux 可从[官方 releases](https://github.com/herdrdev/herdr/releases)下载对应系统和架构的包，按安装文档解压并加入当前用户的 `PATH`。windows 优先用 Windows Terminal；如果公司设备不允许装软件，先遵循设备管理要求，不要改全局执行策略。重新打开终端，运行 `herdr --version` 确认命令可用。

在一个用于练习的目录里输入 `herdr`。进入界面后：

1. 先按 `Ctrl+B`，松开，再按 `v`，把界面向右分成两格。也可以通过窗格的右键菜单分屏。
2. 鼠标点进每一格，分别输入 `echo LEFT` 和 `echo RIGHT`。左格应该显示 `LEFT`，右格显示 `RIGHT`。
3. 按 `Ctrl+B`、松开、再按 `q` 断开界面连接。随后在普通终端重新运行 `herdr`，检查同一个会话和窗格是否仍在。

最后一步只验证**退出界面再连回来**。机器重启不会让原进程继续执行；布局恢复、部分助手能否恢复历史，与后台进程还在运行是两回事。见[终端版快速开始](https://herdr.dev/tui/docs/quick-start/)和[项目说明](https://github.com/herdrdev/herdr)。

## 3 用两个窗格做一次「实现 → 复核」

我们用一个很小的待办需求：`pending(items)` 只返回未完成项，保持顺序，不改变输入。只需要 git、python 3，以及一个已经能使用的终端编程助手。两个窗格可以运行同一种助手，不必先接两家模型服务。

在新目录中用 `git init` 初始化，再建一个名为 `todo.py` 的文件：

```python
def pending(items):
    return items
```

运行 `git add todo.py` 保存对比起点。然后从该目录打开 herdr，分屏并分别启动 `omp`（也可以用你已经配好的其他助手）。启动前，在两边都确认当前目录是这份练习项目。

**左边：负责实现。**

```text
只改 todo.py 的 pending(items)。待办项是含 title 字符串和 done 布尔值的字典。
只保留 done 为 False 的项，保持原顺序，不改变输入。空列表返回空列表。
不要安装依赖、提交或推送。完成后列出改动和已执行的验证。
```

**右边：先等左边交付，再做只读复核。**

```text
只读审查 git diff -- todo.py。不要改任何文件或运行会写入项目的命令。
重点检查：空输入、混有已完成项、顺序和输入是否被修改。
列出还没验证的地方，给我一个可在终端执行的检查命令。
```

为什么先让复核助手等？两边都在同一个目录，看到的是同一份正在变化的文件。同一个人先写完再让另一人验收，不会把半成品当成结果。两个助手都要写文件时，改用各自的 git worktree（独立检出目录），并明确由谁合并。

最后自己跑一遍。下面以 macos 和 linux 的 `python3` 为例；windows 有 Python Launcher 时，把开头换为 `py`。

```bash
git diff -- todo.py
python3 -B -c "from todo import pending; a={'title':'写任务书','done':False}; b={'title':'初始化','done':True}; c={'title':'复核','done':False}; x=[a,b,c]; before=[i.copy() for i in x]; assert pending([])==[]; assert pending(x)==[a,c]; assert x==before; print('OK')"
```

预期是 `OK`。这一步验证的是筛选逻辑；界面上的 `done` 只说明助手已回到可接收输入的状态，不能替代测试。

## 4 两个 agent 到底怎么通信

手动方式就是上一节：从左边拿到交付说明和差异，再发给右边。它简单，而且每次交接都能看清内容。

需要重复跑同一流程时，herdr 的 [cli](https://herdr.dev/tui/docs/cli-reference/#agents) 和本地 [socket api](https://herdr.dev/tui/docs/socket-api/) 可以把这一步编入脚本，或者让一个助手调用 cli。比如在连接同一服务的普通 shell 中用 `herdr agent list` 查找窗格里的助手；确认右边空闲后，可以发一条具体指令：

```bash
herdr agent prompt '目标窗格ID' '只读审查 todo.py 的差异，不要修改文件。' --wait --timeout 30000
```

先用列表中的真实窗格 ID 替换占位符。目标必须是已识别的助手，不是随便一个 shell。等待结束后仍要读返回状态和输出：遇到 `blocked` 应切回窗格核对在等什么；等待超时也不代表消息没送到，重发前先查状态。这里发送的是终端提示词，不会自动共享两边的完整对话、审批权限或任务进度。

我建议先把一个助手的任务书和验收做顺，再加第二个助手。你真正要交接的只有三项：**改动在哪里、按什么标准验收、还有什么没验证**。这三项缺了，窗口再多也不能说明任务做完了。

终端版命令、快捷键和会话边界于 2026 年 12 月 14 日对照[官方文档](https://herdr.dev/tui/docs/)核对。双助手练习是可复现示例，不把示例输出当作模型端到端实测记录。
