# Каталог товаров

Автоматический приём цен из корпоративной сети: [инструкция и Windows-скрипт](integrations/README.md). Подготовка отдельных рабочих и локальных ключей: `npm run catalog:prepare-sync`. До подключения Blob и явного включения `CATALOG_SYNC_ENABLED=true` сайт сохраняет прежний источник цен.

Обработка заказов без Redis и планировщика: [docs/order-deployment.md](docs/order-deployment.md). Используются только существующие Google Sheets и Telegram, со скрытой меткой заказа для проверки повторов.

## Локальная проверка без отправки заказов

Запустите `npm run dev` из корня проекта и откройте http://localhost:3000. Команда подготовит каталог, запустит React и отдельный локальный тестовый API. На сайте появится жёлтое уведомление о тестовом режиме. Остановка — Ctrl+C.

Заказы сохраняются в `.local-test-orders/<номер-заказа>.json` (папка исключена из Git). Файл содержит товары, количество, цены, итог и отметки `not_sent` для Telegram и Google Sheets. Настоящий обработчик `api/submit-order.js` не загружается: этот режим не обращается к внешним сервисам даже при наличии рабочих ключей в окружении. Это проверка оформления заказа и локального сохранения, а не доставки в Telegram или Google Sheets.

`npm start` запускает только интерфейс; для оформления локальных тестовых заказов используйте `npm run dev`. Production-сборка и обработчик заказов на хостинге продолжают работать как раньше. Локальные заказы и прошлый заказ в localStorage на localhost не затрагивают данные рабочего домена.

Источник каталога — `public/Цены.xlsx`. Каждый лист задаёт категорию; столбцы A, B, C содержат код номенклатуры, название и цену. Можно использовать первую строку с заголовками «Код», «Название», «Цена» или начинать сразу с товаров. Пустые строки и пустые листы пропускаются.

Код должен быть уникальным во всей книге и постоянным при переименовании или переносе товара. Для кодов с ведущими нулями используйте текстовый формат ячейки Excel. Фотографии называются по коду товара в `public/product-images/`; при отсутствии фотографии показывается заглушка. Товары без цены не публикуются (с предупреждением). Полностью одинаковые строки в одной категории объединяются с предупреждением; конфликтующие коды останавливают сборку.

`npm run build` автоматически проверяет Excel и создаёт `src/data/catalog.generated.json`. JSON включается в JS-сборку с хешем содержимого, поэтому отдельного запроса Excel из браузера нет. Генерируемый файл не нужно коммитить. Те же действия выполняются перед `npm start` и `npm test`; после редактирования таблицы во время локальной разработки запустите `npm run catalog:build`.

Без синхронизации для обновления цен коммитьте Excel и отправляйте изменения в main. Если хостинг собирает проект командой `npm run build`, дополнительная настройка не нужна. При включённой синхронизации сохранённый прайс имеет приоритет над ценами Excel сборки; push не сбрасывает его. Ошибки кодов, цен и обязательных полей останавливают сборку с указанием листа и строки.

Сохранённые заказы используют `lastOrder:v2` и версию схемы в `src/orderStorage.js`. Старый ключ `lastOrder` удаляется при открытии обновлённого приложения. Остальные данные браузера не очищаются. Новые заказы восстанавливаются только по точному коду, с текущими ценами каталога. При будущей несовместимой смене идентификаторов измените версию и ключ и добавьте удаление предыдущего ключа. Обычная переоценка не требует очистки заказов.

Корзина сохраняется в `cart:v1` в браузере на этом устройстве. В ней только коды товаров и количество. При следующем открытии названия, фотографии и цены берутся из каталога. Недоступные позиции убираются с уведомлением. Открытие корзины не отправляет заказ. Удаление последней позиции или подтверждение заказа очищает корзину. Если есть незавершённый запрос `pendingOrder:v1`, приложение сначала проверяет его статус.

После пяти минут в фоне приложение при возврате сверяет файлы интерфейса с `/asset-manifest.json`. Изменение JavaScript или CSS вызывает перезагрузку только при сохранённой корзине. Пока открыто оформление или проверяется заказ, проверка версии откладывается. При отсутствии сети или ошибке проверки открытая страница продолжает работать. Само обновление service worker перезагрузку не вызывает.

Приложение проверяет цены при возврате и раз в минуту в видимой вкладке. После удаления кода остальные цены продолжают обновляться. Недоступные товары исключаются из списка и корзины с уведомлением. Перенос между категориями сохраняет товар в корзине. Новые позиции, фотографии и структура категорий загружаются вместе с новой сборкой.

Проверка преобразования: `node --test scripts/build-catalog.test.cjs`.

Фотографии версионируются автоматически по содержимому файлов при сборке. Добавление или замена фото меняет его URL (`?v=…`); неизменённые фото сохраняют адрес и продолжают браться из кэша. Используются только существующие AVIF/WebP/PNG/JPG/JPEG-файлы. Для отсутствующих фото сразу записывается адрес заглушки. Чтобы увидеть новые фото во время локальной разработки, выполните `npm run catalog:build`.

Переход на технический кэш `fermagtg-static-V2` однократно удаляет старый статический кэш при обновлении service worker. `lastOrder:v2`, `pendingOrder:v1` и кэш `fermagtg-user-orders` сохраняются. HTML и ответы с ошибками не кэшируются как фотографии. Проверка: `npm run test:cache`.

# Getting Started with Create React App

This project was bootstrapped with [Create React App](https://github.com/facebook/create-react-app).

## Available Scripts

In the project directory, you can run:

### `npm start`

Runs the app in the development mode.\
Open [http://localhost:3000](http://localhost:3000) to view it in your browser.

The page will reload when you make changes.\
You may also see any lint errors in the console.

### `npm test`

Launches the test runner in the interactive watch mode.\
See the section about [running tests](https://facebook.github.io/create-react-app/docs/running-tests) for more information.

### `npm run build`

Builds the app for production to the `build` folder.\
It correctly bundles React in production mode and optimizes the build for the best performance.

The build is minified and the filenames include the hashes.\
Your app is ready to be deployed!

See the section about [deployment](https://facebook.github.io/create-react-app/docs/deployment) for more information.

### `npm run eject`

**Note: this is a one-way operation. Once you `eject`, you can't go back!**

If you aren't satisfied with the build tool and configuration choices, you can `eject` at any time. This command will remove the single build dependency from your project.

Instead, it will copy all the configuration files and the transitive dependencies (webpack, Babel, ESLint, etc) right into your project so you have full control over them. All of the commands except `eject` will still work, but they will point to the copied scripts so you can tweak them. At this point you're on your own.

You don't have to ever use `eject`. The curated feature set is suitable for small and middle deployments, and you shouldn't feel obligated to use this feature. However we understand that this tool wouldn't be useful if you couldn't customize it when you are ready for it.

## Learn More

You can learn more in the [Create React App documentation](https://facebook.github.io/create-react-app/docs/getting-started).

To learn React, check out the [React documentation](https://reactjs.org/).

### Code Splitting

This section has moved here: [https://facebook.github.io/create-react-app/docs/code-splitting](https://facebook.github.io/create-react-app/docs/code-splitting)

### Analyzing the Bundle Size

This section has moved here: [https://facebook.github.io/create-react-app/docs/analyzing-the-bundle-size](https://facebook.github.io/create-react-app/docs/analyzing-the-bundle-size)

### Making a Progressive Web App

This section has moved here: [https://facebook.github.io/create-react-app/docs/making-a-progressive-web-app](https://facebook.github.io/create-react-app/docs/making-a-progressive-web-app)

### Advanced Configuration

This section has moved here: [https://facebook.github.io/create-react-app/docs/advanced-configuration](https://facebook.github.io/create-react-app/docs/advanced-configuration)

### Deployment

This section has moved here: [https://facebook.github.io/create-react-app/docs/deployment](https://facebook.github.io/create-react-app/docs/deployment)

### `npm run build` fails to minify

This section has moved here: [https://facebook.github.io/create-react-app/docs/troubleshooting#npm-run-build-fails-to-minify](https://facebook.github.io/create-react-app/docs/troubleshooting#npm-run-build-fails-to-minify)
