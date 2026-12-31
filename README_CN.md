# Motmot React

[English](README.md) · **简体中文**　 [![Canvas CI](https://github.com/yamiyang/motmot-react/actions/workflows/canvas.yml/badge.svg?branch=master)](https://github.com/yamiyang/motmot-react/actions/workflows/canvas.yml)

用 React 管理状态、组件身份和生命周期。把一棵组件树交给 Motmot 绘制，支持图层缓存、弹性布局和 Worker 渲染。

- **React 19.3 源码预览**　在现有页面嵌入 Canvas，也可以通过 createRoot 接管独立画布。
- **增量更新**　回调保留在主线程。Worker 接收变动的节点，绘制后传回位图。
- **混合应用**　宿主页面负责无障碍语义。输入框、滑块、选择器、开关或表格会让该画布切回主线程。
- **应用层接入**　主线程的 Motmot 应用运行时可通过 `motmot-react/host` 的 `createHostRoot` 直接接收包含当前回调的不可变分支。React 在提交布局后取得组件句柄。[接口测试](test/host.test.cjs) 覆盖列表重排、句柄、隐藏和卸载。

[接入教程](https://yamiyang.github.io/motmot/?lang=zh#/docs/react) · [在线体验](https://yamiyang.github.io/motmot/react/?lang=zh) · [同屏对比 React DOM](https://yamiyang.github.io/motmot/react/?compare=1&lang=zh) · [Vite 示例](https://github.com/yamiyang/motmot/tree/master/examples/react) · [性能对比](https://github.com/yamiyang/motmot/tree/master/examples/react/bench)
