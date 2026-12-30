---
title: "将namespace-scoped的operator修改成cluster-scoped"
description: "把 operator 从监听单个命名空间改成集群范围，除了调整 manager，还要修改资源作用域、重新生成 crd 并更新 rbac 和部署配置。"
pubDatetime: 2020-07-29T12:12:05+08:00
tags: ["kubernetes", "学习笔记"]
---
## 修改main函数

在main.go中，manager.New时，将namespace参数修改成空。

## 修改api的scope

在types.go文件中，修改scope为Cluster.

## 生成新的crd

operator-sdk generate crds

## 修改rbac

将rbac从role修改成clusterrole，rolebinding修改成clusterrolebind。

## 修改operator.yaml

将operator.yaml中的WATCH_NAMESPACE修改成空，然后就可以重新编译测试了。需要注意，代码中使用WATCH_NAMESPACE的地方都需要修改。并确保修改获取cluster-scoped的obj的相关代码。

## 修改cr.Namespace

当crd是cluster-scoped时，cr.Namespace会变成空，这部分需要特殊处理。

## ref

https://developers.redhat.com/blog/2020/06/26/migrating-a-namespace-scoped-operator-to-a-cluster-scoped-operator/
