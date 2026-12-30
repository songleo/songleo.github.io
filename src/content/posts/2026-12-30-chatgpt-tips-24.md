---
title: "chatgpt小贴士（二十四）"
description: "让付费模型写任务书、本地千问执行，节省调用费用。用 dots 调度多台电脑，在手机上用侧边聊天追问。"
pubDatetime: 2026-12-30T17:03:00+08:00
tags: ["chatgpt", "codex", "tips"]
draft: false
---

这是一个系列文章，主要分享我最近使用 chatgpt 过程中的一些小技巧，每次分享 3 点，希望你能有所收获。

## 1 让 codex 写任务书，本地千问执行，更省钱

我会让 codex 里的付费模型先写一份任务书，把**要做什么、怎么做、怎样算完成**写清楚，再交给本地部署的千问去执行。像批量处理文件这样的重复工作，任务书写一次就能反复用，省下不少付费模型的调用费用。

## 2 用 dots 调度多台电脑，电脑之间不用直连

家里的 mac 和办公室的 windows 电脑，即使不在同一个局域网，也能一起干活。在每台电脑上登录 chatgpt 桌面端，分别[授权同一个 dot 访问](https://learn.chatgpt.com/docs/dots/computers-and-apps)，保持电脑联网、应用开着，就可以让它给每台电脑各开一个任务，最后汇总结果。

## 3 在手机上用侧边聊天追问，不打断主任务

在手机上看 codex 任务时，遇到看不懂的报错，我会选中那段文字，点[在侧边聊天中提问](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)，也可以直接输入 `/side 这条报错是什么意思？`。主任务继续跑，等我弄明白了，确实需要调整方向时，再回到主对话里说。
