---
title: "openshift安装vault"
description: "使用 helm 在 openshift 上部署 vault，完成初始化、解封并测试键值存储。"
pubDatetime: 2022-01-12T00:12:05+08:00
tags: ["openshift", "vault", "部署", "云原生"]
---
### 安装helm

```
$ curl -fsSL -o get_helm.sh https://raw.githubusercontent.com/helm/helm/main/scripts/get-helm-3
$ chmod 700 get_helm.sh
$ ./get_helm.sh
```

### 安装vault

将vault的helm repo克隆到本地，以下示例使用 v0.18.0：

```
$ git clone https://github.com/hashicorp/vault-helm.git
$ git checkout -b v0.18.0 v0.18.0
```

修改values.yaml文件适配openshift：

```
global:
  openshift: true
server:
  route: true
ui:
  enabled: true
```

安装vault：

```
$ kubectl create namespace vault
$ helm install vault . -n vault
$ helm status vault -n vault
```

查看vault pod，会发现pod没有正常运行，是因为vault需要初始化和解封才能使用：

```
$ k get po -n vault
NAME                                    READY   STATUS    RESTARTS   AGE
vault-0                                 0/1     Running   0          5m4s
vault-agent-injector-5bcd77b757-fdbmf   1/1     Running   0          5m4s
```

进入 vault pod 初始化并解封。下方输出仅展示格式，实际解封密钥应由不同的保管人分别保管。不要把密钥或初始根令牌写入命令历史、终端日志或文档。

```
$ kubectl exec -n vault -it vault-0 -- /bin/sh
/ $ vault operator init
Unseal Key 1: <unseal-key-1>
Unseal Key 2: <unseal-key-2>
Unseal Key 3: <unseal-key-3>
Unseal Key 4: <unseal-key-4>
Unseal Key 5: <unseal-key-5>

Initial Root Token: <initial-root-token>

Vault initialized with 5 key shares and a key threshold of 3. Please securely
distribute the key shares printed above. When the Vault is re-sealed,
restarted, or stopped, you must supply at least 3 of these keys to unseal it
before it can start servicing requests.

Vault does not store the generated master key. Without at least 3 keys to
reconstruct the master key, Vault will remain permanently sealed!

It is possible to generate new unseal keys, provided you have a quorum of
existing unseal keys shares. See "vault operator rekey" for more information.
/ $ vault operator unseal
/ $ vault operator unseal
/ $ vault operator unseal
$ k get po -n vault
NAME                                    READY   STATUS    RESTARTS   AGE
vault-0                                 1/1     Running   0          10m
vault-agent-injector-5bcd77b757-fdbmf   1/1     Running   0          10m
```

可以看到pod已经正常运行。

### 测试vault

先按提示登录 vault。日常操作应使用权限受限的身份，完成初始化和权限配置后及时吊销初始根令牌。

```
$ kubectl exec -n vault -it vault-0 -- /bin/sh
/ $ vault login -no-print
```

创建secret测试vault：

```
/ $ vault secrets enable -path=demo kv-v2
Success! Enabled the kv-v2 secrets engine at: demo/
/ $ vault kv put demo/secret k1=v1 k2=v2
Key                Value
---                -----
created_time       2022-01-12T09:55:22.474848432Z
custom_metadata    <nil>
deletion_time      n/a
destroyed          false
version            1
/ $ vault kv get demo/secret
======= Metadata =======
Key                Value
---                -----
created_time       2022-01-12T09:55:22.474848432Z
custom_metadata    <nil>
deletion_time      n/a
destroyed          false
version            1

=== Data ===
Key    Value
---    -----
k1     v1
k2     v2
```

可以看到，已经能正常创建secret，至此，安装完毕。

### 参考

- https://medium.com/hybrid-cloud-engineering/vault-integration-into-openshift-container-platform-b57c175a79da
