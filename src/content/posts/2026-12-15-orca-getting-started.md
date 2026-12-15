---
title: "从零开始使用 orca：让两个编程助手在独立工作树里改同一个需求"
description: "用一个小型待办练习，从安装 orca 到创建两个 git 工作树，用同一份任务书和测试比较两种实现。"
pubDatetime: 2026-12-15T09:00:00+08:00
tags: ["ai", "工具", "学习笔记", "最佳实践"]
draft: true
---

假设你想让两个编程助手各写一版「只看未完成的待办」。如果它们都在同一个目录里改 `todo.py`，后写的可能覆盖先写的。最后即使测试通过，你也未必知道测的是谁的版本。

orca 的用处是把任务、代码目录、助手和改动放在同一个桌面界面里。这篇文章只做一件事：从同一个 git 提交开出两份工作目录，让两个助手各自修改，再用同一把尺子验收。不需要真实业务仓库，也不需要开通额外的模型账号来凑两个工具。

## 1 先弄清楚：orca 管什么

**git worktree（工作树）**可以理解成同一本代码库的两个独立工作目录。左边改 `todo.py`，右边的文件不会跟着变；两个工作树仍共享 git 仓库的历史。orca 可以帮你创建、切换这些工作树，并在旁边显示各自的终端和代码差异。[orca 工作树文档](https://orca.dev/docs/model/worktrees)

| 你要解决的问题 | 更适合的工具 |
| --- | --- |
| 让一个助手读项目、改代码、跑测试，或者给它换模型 | omp 等编程助手 |
| 在终端里同时查看多个助手、命令和等待状态 | herdr |
| 用桌面界面管理不同编程助手的工作树、文件和差异 | orca |
| 已经习惯桌面 codex，而且现有任务、工作树和审查都够用 | 继续用现有流程 |

orca 不是模型服务。里面启动的 codex、omp 等工具仍按自己的配置和账号运行。两个助手可以用同一种工具各开一轮；换服务商是可选项，不是练习的前提。工作树分开了文件，**不等于将助手关进安全沙箱**。

## 2 安装后，先看权限再启动助手

1. 从 [orca 官方安装页](https://orca.dev/docs/install)下载对应系统的桌面版，选稳定版。首次练习跳过旧配置导入，也不用开远程或 bots。
2. 至少准备一种已配置的编程助手。例如在普通终端运行 `codex --version`，再确认它能正常启动。如果只装了桌面应用、终端找不到 `codex`，先按 [orca 的 codex 接入说明](https://orca.dev/docs/agents/codex)核对真正运行助手的环境。windows 原生和 WSL 不要混着装依赖或找命令。
3. 在 orca 的 **Settings → Agents → Agent Permissions** 选 **Manual**，再新开会话。官方文档提示，新会话的默认启动配置可能跳过工具本身的审批；如果自己改过某个助手的启动参数，还要单独检查，已有会话不会随全局设置自动改变。[支持的助手及权限说明](https://orca.dev/docs/agents/supported)

只在下面的练习目录动手。不给助手真实密钥，也不授权提交、推送或读取其他目录。看到不认识的命令时，先看它要读写哪里再决定。

## 3 准备一份可复制的起点

需要 git 和 Python 3。在一个空目录里运行下面的命令；如果 `orca-todo-demo` 已经存在，就换个目录名。

```text
mkdir orca-todo-demo
cd orca-todo-demo
git init -b main
```

用编辑器新建 `todo.py`，先写一个还没实现筛选的版本：

```python
def pending(items):
    return items
```

再新建 `test_todo.py`。把测试放进起始提交，这样两个助手拿到的是**同一份验收标准**。

```python
import unittest

from todo import pending


class PendingTest(unittest.TestCase):
    def test_empty_list(self):
        self.assertEqual(pending([]), [])

    def test_all_done(self):
        self.assertEqual(pending([{"title": "已完成", "done": True}]), [])

    def test_filter_preserves_order(self):
        first = {"title": "第一项", "done": False}
        last = {"title": "第三项", "done": False}
        done = {"title": "第二项", "done": True}
        self.assertEqual(pending([first, done, last]), [first, last])

    def test_does_not_mutate_input(self):
        items = [
            {"title": "已完成", "done": True},
            {"title": "未完成", "done": False},
        ]
        before = [item.copy() for item in items]
        pending(items)
        self.assertEqual(items, before)
```

```text
git add todo.py test_todo.py
git commit -m "Add todo exercise baseline"
git status --short
```

如果 git 提示没有提交者身份，先给这个练习仓库配置自己的 git 姓名和邮箱，不需要改全局设置。初始版本的筛选测试应该失败，这说明测试能发现已知问题；等两版改完后再比较。

## 4 在 orca 里开两个工作树，交同一份任务书

1. 在侧栏点 **Add Repo**，选择刚才的 `orca-todo-demo`。确认创建工作树时用的是本地 `main`，这个练习不需要配置远端。
2. 用仓库旁的加号创建 `todo-a` 和 `todo-b`。两次都从同一个起点创建，不要在 A 改完后让 B 从 A 的分支开始。
3. 在各自的工作树启动助手。可以两边都用 codex，也可以一边用 codex、一边用 omp。给两边贴**完全相同**的任务书。[官方首次会话教程](https://orca.dev/docs/first-session)

```text
在当前工作树里实现 todo.py 的 pending(items)。
每条待办含 title 字符串和 done 布尔值。只返回未完成项，保持顺序，
不改变输入列表或条目。空列表应返回空列表。
只改 todo.py，不得改测试、安装依赖、提交或推送。
完成后说明改动、测试命令和未验证的范围。
```

想确认两边是否真的分开，可以在各自的普通终端运行：

```text
git worktree list
git rev-parse --show-toplevel
git rev-parse HEAD
```

预期两个根目录不同，而起始提交相同。如果根目录相同，先停下检查，别让两个助手同时写这个目录。

## 5 同样的测试，比各自的「已完成」可靠

到每个工作树分别运行：

```text
git status --short
git diff main -- todo.py test_todo.py
```

然后在 macos 或 linux 运行 `python3 -B -m unittest -v test_todo`；Windows 有 Python Launcher 时运行 `py -B -m unittest -v test_todo`。预期是 **4 项全部通过**，且只有 `todo.py` 改动。也可以用 orca 的差异查看器逐个核对文件。[orca 审查文档](https://orca.dev/docs/review/diff-viewer)

如果两版都通过，我会选改动小、最容易读懂的一版。比如一个实现只按 `done` 筛选，另一个顺手重排、加缓存或改了接口，即使测试是绿的，也先选前者。某个助手说「完成」、另一个显示「等待」，只是进度；要不要采用，取决于改动和测试。这个练习到此结束，不需要合并、推送或创建 PR。

## 6 有必要换工作流吗

如果主要用一个助手写代码，现有工具足够。orca 值得尝试的时机，是你经常要让两种助手从**同一个起点**跑两套方案，再自己挑一套。等上面的流程跑顺了，再用它比较「熟悉的云端助手」和「已有的本地模型工作流」，记下同一任务的测试结果、返工次数和耗时；别只比较谁先说完成。

操作路径根据 2026 年 12 月 15 日查阅的 [orca 官方文档](https://orca.dev/docs)整理。已在 Linux 使用 git 和 Python 验证工作树互不覆盖，示例实现的 4 项测试通过。orca 桌面界面和双助手交互按官方文档整理，未做端到端实测。
