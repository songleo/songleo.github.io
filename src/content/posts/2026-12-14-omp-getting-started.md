---
title: "从零开始使用 oh-my-pi：安装、连接模型与第一次改代码"
description: "从安装 omp 和连接模型开始，用一个不依赖真实项目的待办练习，学会给编程助手写任务书、审查差异并运行测试。"
pubDatetime: 2026-12-14T19:45:00+08:00
tags: ["ai", "工具", "学习笔记", "最佳实践"]
draft: true
---

如果只是问 ai 一段代码怎么写，聊天窗口就够了。项目里有代码、测试和说明时，麻烦在于：它看到了哪些文件？有没有顺手改别的东西？它说「已完成」时，我怎么验收？

oh-my-pi（命令叫 `omp`）把这个过程放进终端。本文用一个小练习走完四步：打开助手、连接模型、交代任务、自己验收。不需要准备真实项目，也不需要先配置子代理。

## 1 先弄明白：模型和 omp 分别做什么

| 名称 | 在这个练习里做什么 |
| --- | --- |
| 模型 | 理解需求，生成代码并判断下一步 |
| omp | 在终端运行编程助手，提供读文件、编辑和运行命令等工具 |
| 工作目录 | 指定这次练习的文件放在哪里 |
| 测试 | 用可运行的断言检查代码，而不是看助手的总结 |

omp 源自 [pi](https://github.com/badlogic/pi-mono)。它本身不提供一个免费模型账号。使用云端模型前，先确认服务商、访问权限、计费和用量；项目片段也可能作为上下文发给服务商。第一次选一个空目录，只放教学数据，不要在家目录或公司代码仓库直接开始练习。

## 2 安装并检查版本

需要一个终端、可用的模型账号，以及运行练习所需的 [git](https://git-scm.com/downloads) 和 [python 3](https://www.python.org/downloads/)。windows 可以打开 PowerShell，macos 和 linux 使用自己的终端。

macos 已有 Homebrew 时，可以使用项目提供的 tap：

```bash
brew install can1357/tap/omp
omp --version
```

linux 以及没有 Homebrew 的 macos，可按[官方安装页](https://omp.sh/docs/install)选择独立安装器。windows 使用同页的 PowerShell 安装方式。先核对安装来源；若设备策略禁止运行安装脚本，不要为这次练习放宽全局设置。安装后重新打开终端，再确认 `omp --version` 有输出。

## 3 先确认模型能回答，再碰代码

在终端运行 `omp`。进入它的对话界面后输入 `/login`，按提示选择自己已有账号的服务商。再输入 `/model`，选一个当前账号确实可用的模型。斜杠命令在 omp 里输入，不是在 PowerShell 或 bash 提示符下输入。

发一个短请求：「只回答 OK，不读取或修改文件，不运行命令。」收到回答后，才开始下一步。找不到模型时，优先核对登录的是哪个服务商、有没有对应权限；出现限额错误时，查服务商账户，不要盲目重装 omp。真实密钥别贴进对话、截图、项目或 git。查看[快速入门](https://omp.sh/docs/quickstart)和[数据流向说明](https://omp.sh/docs/privacy)。

## 4 给待办应用加一个「只看未完成」的筛选

先退出当前会话，在普通终端新建练习目录。以下命令在 PowerShell、bash 和 zsh 中都可使用；若目录已存在，换一个新名字。

```text
mkdir omp-todo-demo
cd omp-todo-demo
git init
```

新建 `todo.py`，内容如下：

```python
def pending(items):
    """返回尚未完成的待办。"""
    return items
```

用 git 暂存这个起点，再启动新会话。这里不用提交，后面的 `git diff` 会比较工作区和暂存的起点。

```text
git add todo.py
omp
```

把这段任务书发给 omp：

```text
这是一个练习目录。先读 todo.py，再完成 pending(items)。
每项有 title（字符串）和 done（布尔值）。
只返回 done 为 False 的项，保持原顺序，不修改输入列表。
只允许修改 todo.py；不要装依赖、读取其他目录、提交或推送。
完成后说清楚改了什么、验证了什么、还有什么没验证。
```

如果看到一条你没预期的命令，先看清它要操作哪里、为什么必要。在本例中，不需要网络、依赖安装或写入其他目录。任务书能减少误解，不能替代工具权限；可再阅读[工具审批说明](https://omp.sh/docs/approvals)。

## 5 自己验收，不把「完成」当「通过」

退出 omp，回到普通终端：

```text
git status --short
git diff -- todo.py
```

应当只看到 `todo.py` 的预期改动。再创建 `test_todo.py`，复制下面的验收用例。第一例是空输入，第二例检查筛选、顺序和输入都符合约定。

```python
import unittest

from todo import pending


class PendingTest(unittest.TestCase):
    def test_empty(self):
        self.assertEqual(pending([]), [])

    def test_filter_without_mutating(self):
        items = [
            {"title": "写任务书", "done": False},
            {"title": "初始化目录", "done": True},
            {"title": "检查 diff", "done": False},
        ]
        before = [item.copy() for item in items]
        self.assertEqual(pending(items), [before[0], before[2]])
        self.assertEqual(items, before)
```

windows 运行 `py -B -m unittest -v test_todo`，macos 或 linux 运行 `python3 -B -m unittest -v test_todo`。预期是 **2 个测试通过**，末尾显示 `OK`。如果出错，把失败断言和触发输入给助手，让它只修那一处。不要为了让测试变绿而降低验收标准。

## 6 下一步：什么时候考虑子代理

单文件变更先用一个会话就够了。任务扩大后，可以把「实现」和「只读审查」分开。omp 有[内置子代理](https://omp.sh/docs/subagents)，适合由一个主会话委派工作、收回结果；如果你希望把不同 agent 放在各自的终端里，切换过去亲自看输出，那是 herdr 这类工具的用途。

开始时最值得练习的不是并发，而是写清楚「只改什么、怎样算完成」。上面这份任务书和两条测试，比一句「帮我优化待办功能」更好用。

安装和交互路径于 2026 年 12 月 14 日对照[官方文档](https://omp.sh/docs/)核对。测试的 `OK` 是练习验收标准，不代表已经用读者的模型账号实测。
