---
title: "自动化学习之基于awx构建自动化系统"
description: "用 kind 在本地搭建 kubernetes 集群，安装 ingress-nginx 和 awx operator，部署 awx 并检查服务能否正常访问。"
pubDatetime: 2024-01-07T00:12:05+08:00
tags: ["ansible", "自动化", "学习笔记"]
---
automation-learning-building-an-automation-system-based-on-awx
### 前提条件

需要提前安装以下软件：

- [Docker Desktop](https://docs.docker.com/desktop/) 4.26.1
- [kind](https://github.com/kubernetes-sigs/kind) v0.20.0
- [jq](https://github.com/jqlang/jq)

### 构建awx自动化系统

```
$ git clone git@github.com:songleo/automation-system.git
$ git checkout 1.0.0
$ cd automation-system
$ ./install.sh
```

install.sh脚本使用kind创建一个k8s集群，部署ingress-nginx和awx operator v2.10.0，然后安装awx。如果kind中下载pod镜像很慢，可以先在本地下载好镜像，然后使用kind将本地镜像导入kind集群，方便pod快速创建启动，命令如下：

```
kind load docker-image quay.io/ansible/awx-operator:2.10.0 --name awx
kind load docker-image postgres:13 --name awx
kind load docker-image docker.io/redis:7 --name awx
kind load docker-image quay.io/ansible/awx:23.6.0 --name awx
kind load docker-image quay.io/ansible/awx-ee:latest --name awx
```

### 查看部署的awx

可以看到awx和ingress-nginx operator都已经部署完成。

```
$ k get po -n awx
NAME                                               READY   STATUS    RESTARTS   AGE
awx-operator-controller-manager-7577b7567d-5smb4   2/2     Running   0          6m48s
awx-postgres-13-0                                  1/1     Running   0          5m47s
awx-task-58fd4c5c84-fm8j5                          4/4     Running   0          5m5s
awx-web-854949c456-sghg7                           3/3     Running   0          3m23s
$ k get po -n ingress-nginx
NAME                                        READY   STATUS      RESTARTS   AGE
ingress-nginx-admission-create-9vmdp        0/1     Completed   0          6m57s
ingress-nginx-admission-patch-nq78p         0/1     Completed   2          6m57s
ingress-nginx-controller-864894d997-q5bvn   1/1     Running     0          6m56s
```

### 访问awx

安装awx时通过 Secret 设置管理员密码。请在本地替换示例密码，不要把真实密码提交到仓库。通过 ingress 暴露服务时，还要指定 path 和 hostname，awx 配置如下：

```
$ cat awx/awx.yaml
apiVersion: awx.ansible.com/v1beta1
kind: AWX
metadata:
  name: awx
  namespace: awx
spec:
  admin_user: admin
  admin_password_secret: awx-admin-password
  service_type: clusterip
  ingress_type: ingress
  ingress_path: /awx
  ingress_annotations: |
    kubernetes.io/ingress.class: nginx
  hostname: automation.example.com
---
apiVersion: v1
kind: Secret
metadata:
  name: awx-admin-password
  namespace: awx
stringData:
  password: "<your-admin-password>"
```

在本机 `/etc/hosts` 文件中添加域名和 ip 映射，把示例中的 `192.0.2.40` 换成实际的 ingress 地址：

```
$ cat /etc/hosts | grep automation
192.0.2.40 automation.example.com
```

现在就可以访问 `http://automation.example.com/awx/#/home` 登录 awx。你也可以在命令行验证awx服务状态：

```
$ curl -s http://automation.example.com/awx/api/v2/ping/ | jq .
{
  "ha": false,
  "version": "23.6.0",
  "active_node": "awx-web-854949c456-sghg7",
  "install_uuid": "<install_uuid>",
  "instances": [
    {
      "node": "awx-task-58fd4c5c84-fm8j5",
      "node_type": "control",
      "uuid": "<uuid>",
      "heartbeat": "2024-01-07T00:53:21.513707Z",
      "capacity": 160,
      "version": "23.6.0"
    }
  ],
  "instance_groups": [
    {
      "name": "controlplane",
      "capacity": 160,
      "instances": [
        "awx-task-58fd4c5c84-fm8j5"
      ]
    },
    {
      "name": "default",
      "capacity": 0,
      "instances": []
    }
  ]
}
```

至此，基于awx构建的自动化系统完成，后面会介绍如何通过ansible playbook配置awx，然后运行playbook。

### 参考

- https://github.com/songleo/private-cloud
