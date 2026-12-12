---
title: "使用certbot申请和更新letsencrypt证书"
description: "通过 azure dns 插件完成域名验证，用 certbot 申请证书，并在自动续期成功后重载 nginx。"
pubDatetime: 2023-04-13T00:12:05+08:00
tags: ["安全", "学习笔记"]
---
### 使用pip安装certbot和azure dns插件

```
pip install certbot certbot-dns-azure
```

### 创建[azure配置文件](https://docs.certbot-dns-azure.co.uk/en/latest/#configuration)

在home目录创建`.azure.ini`文件，替换成你的azure service principal：

```
dns_azure_sp_client_id = <client-id>
dns_azure_sp_client_secret = <client-secret>
dns_azure_tenant_id = <tenant-id>

dns_azure_environment = "AzurePublicCloud"

dns_azure_zone1 = example.com:/subscriptions/<subscription-id>/resourceGroups/<resource-group>
```

用 `chmod 600 ~/.azure.ini` 限制文件访问权限，不要将它提交到版本库。请将示例域名和邮箱也替换成自己的值。

### 申请证书

```
certbot certonly \
        --authenticator dns-azure \
        --preferred-challenges dns \
        --noninteractive \
        --agree-tos \
        --email admin@example.com \
        --domains example.com \
        --dns-azure-config ~/.azure.ini
```

### 更新证书

```
certbot renew \
        --deploy-hook 'systemctl reload nginx' \
        --max-log-backups 60
```

可以将更新证书的命令创建成cronjob，每天运行一次。证书需要续期且成功更新后，certbot 才会执行这里的 deploy hook，让 nginx 重载证书。例如：

```
# crontab -l
0 0 * * * /usr/local/bin/certbot renew --deploy-hook 'systemctl reload nginx' --max-log-backups 60
```
