# 3D-модель Биг-Бена

Секция «До Нового года» (js/bigben.js) загружает файл **`models/big-ben.glb`**.

Модель: «Big Ben» by Julian Toquica, Sketchfab,
https://sketchfab.com/3d-models/big-ben-b5f82ba2e3614be2a69755a2a613579a,
лицензия CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Автор указан в подвале сайта.

Циферблаты в этом файле — материал `Material.007` (см. CLOCK_MAT в js/bigben.js): они светятся,
и по ним код сам находит высоту часов и разворачивает башню циферблатом к зрителю.
Если файла нет, секция показывает сообщение, куда его положить (плоская картинка не подставляется).
