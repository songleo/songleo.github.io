---
title: "配置新mac"
description: "换一台 mac，怎样把常用的开发环境配回来？列出要装的桌面软件、命令行工具，以及 git、bash 和远程登录相关的设置。"
pubDatetime: 2024-03-07T00:12:05+08:00
tags: ["macos", "学习笔记"]
---
### 软件

- chrome
- dash
- docker desktop
- podman desktop
- iterm
- mysql workbench
- qq music
- redis insight
- slack
- visual studio code
- vmware fusion
- wechat
- youdao dictionary
- sogou

### 命令行工具

- ansible
- aws
- awx-cli
- az
- certbot
- flux
- git
- gitops
- grafana-cli
- golang
- helm
- jq
- jsonnet
- kubectl
- kustomize
- node_exporter
- oc
- operator-sdk
- prometheus
- promtool
- pulp
- rosa
- sops
- terraform
- tower-cli
- yq
- kind
- python: brew install python
- sshpass: brew install sshpass

### 配置

#### git

以下姓名、邮箱和主机映射均为示例，使用时请换成自己的配置。

```
ssh-keygen -t rsa -b 4096 -C "user@example.com"
cat ~/.ssh/id_rsa.pub
git config --global user.email "user@example.com"
git config --global user.name "Your Name"
git config --global color.ui auto
git config --global --add --bool push.autoSetupRemote true
```

### /etc/hosts

```
# local vm
192.0.2.11 h1
192.0.2.12 h2
192.0.2.13 h3

# private-cloud
192.0.2.16 cloud.example.com

# github
# 192.30.255.112 github.com
```

### cmd

```
mkdir -p ~/share/git
```

### bash

```
brew install bash-completion@2
echo "/opt/homebrew/bin/bash" >> /etc/shells
chsh -s /usr/local/bin/bash
```

### jumpvm

更新public key到authorized_key。
