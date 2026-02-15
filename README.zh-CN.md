# KRSS 浏览器扩展

[English Documentation](README.md) | [中文文档](README.zh-CN.md)

## 简介
KRSS  是一个最少功能的RSS阅读浏览器扩展，浏览器侧边栏中运行。支持OPML导入导出、已读/未读状态标记等功能。

## 功能特性
- 📰 在浏览器侧边栏中阅读RSS订阅
- 📋 支持OPML格式的导入和导出
- ✅ 已读/未读状态标记
- 🔄 自动刷新订阅内容
- 🌐 多语言支持（中文/英文）
- 💾 本地存储订阅数据

## 安装方法
1. 打开Chrome/Edge浏览器
2. 进入扩展管理页面（chrome://extensions/ 或 edge://extensions/）
3. 开启"开发者模式"
4. 点击"加载已解压的扩展程序"
5. 选择项目根目录下的 `extension` 文件夹

## 使用方法
1. 点击浏览器工具栏中的扩展图标打开侧边栏
2. 点击"添加订阅"输入RSS feed URL
3. 或点击"导入OPML"批量导入订阅
4. 点击文章标题阅读内容，系统会自动标记为已读
5. 使用右键菜单可以标记为未读或在新标签页打开

## 截图示例

![扩展图标](docs/images/1.png) *工具栏图标*

![侧边栏界面](docs/images/2.png) *带RSS订阅的侧边栏*

![文章阅读视图](docs/images/3.png) *文章内容显示*

## 项目结构
```
krss/
├── extension/           # 扩展核心文件
│   ├── _locales/       # 多语言文件
│   │   ├── en/         # 英文语言包
│   │   └── zh_CN/      # 中文语言包
│   ├── background/     # 后台服务
│   ├── icons/          # 扩展图标
│   ├── lib/           # 工具库
│   │   ├── feed-parser.js    # RSS解析
│   │   ├── i18n.js           # 国际化
│   │   ├── opml-parser.js    # OPML解析
│   │   └── storage.js        # 存储管理
│   └── sidepanel/      # 侧边栏界面
├── hn-popular-blogs-2025.opml  # 示例OPML文件
├── README.md           # 英文文档
└── README.zh-CN.md     # 中文文档
```

## 开发说明
这是一个基于Manifest V3的Chrome扩展，使用现代JavaScript开发。

## 许可证
MIT License