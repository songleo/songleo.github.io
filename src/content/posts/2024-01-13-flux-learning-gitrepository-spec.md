---
title: "flux学习之gitrepository spec"
description: "整理 flux 的 GitRepository 配置字段，说明如何指定分支或标签、引用凭证、设置检查间隔和验证签名。"
pubDatetime: 2024-01-13T00:12:05+08:00
tags: ["flux", "学习笔记"]
---
### url

git repo的url。

### secretRef

访问git repo的凭证。

### interval

多久检查一次repo的更新。

### timeout

git操作超时定义。

### ref

使用的分支或者标签等。

### verify

是否验证签名。

### ignore

定义需要忽略的文件。

### suspend

是否暂停更新。

### gitImplementation

git的实现。

### recurseSubmodules

是否允许克隆子模块。

### include

指定包含的gitrepository。

### accessFrom

定义可以引用这个对象的ns，暂未实现。

### 举例

```
---
apiVersion: source.toolkit.fluxcd.io/v1
kind: GitRepository
metadata:
  name: kubernetes-apps
  namespace: flux-system
spec:
  interval: 1m0s
  ref:
    branch: main
  url: https://github.com/songleo/kubernetes-apps
```

示例仓库 `https://github.com/songleo/kubernetes-apps` 已无法公开访问，使用时请将 `spec.url` 换成自己的仓库地址。上面的 GitRepository 每分钟检查一次 main 分支的更新。要把配置应用到 kubernetes 集群，还需要用 Kustomization 等资源引用这个源。

### ref

- https://github.com/fluxcd/source-controller/blob/v1.2.4/api/v1beta2/gitrepository_types.go
