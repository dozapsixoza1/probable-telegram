import asyncio
import socket
from aiogram import Bot, Dispatcher
from aiogram.filters import Command
from aiogram.types import Message, InlineKeyboardMarkup, InlineKeyboardButton
from aiogram.utils.keyboard import InlineKeyboardBuilder
from aiogram.exceptions import TelegramBadRequest

# --- НАСТРОЙКИ ---
TOKEN = '8642199519:AAH4MkNhzM39yXi26niM2BygKofFleud1rk'
SERVER_IP = '188.165.138.225' # Укажи IP твоего CRMP сервера
SERVER_PORT = 7777      # Укажи порт твоего CRMP сервера
UPDATE_INTERVAL = 60    # Интервал обновления в секундах

bot = Bot(token=TOKEN)
dp = Dispatcher()

def get_keyboard() -> InlineKeyboardMarkup:
    """Генерация клавиатуры со ссылками проекта"""
    builder = InlineKeyboardBuilder()
    
    # Первый ряд: Форум и ТГ
    builder.row(
        InlineKeyboardButton(text="🌐 Форум", url="http://wh30881.web2.maze-tech.ru"),
        InlineKeyboardButton(text="📢 ТГ-канал", url="https://t.me/bscvd_dev")
    )
    # Второй ряд: ВК
    builder.row(
        InlineKeyboardButton(text="👥 ВК Паблик", url="https://vk.ru/trinityonline")
    )
    # Третий ряд: Владельцы
    builder.row(
        InlineKeyboardButton(text="👨‍💻 Владелец (Егор)", url="https://t.me/gmailkaratel"),
        InlineKeyboardButton(text="👨‍💻 Владелец (Сергей)", url="https://t.me/serega_taker")
    )
    
    return builder.as_markup()

def get_crmp_online(ip, port):
    """Пинг CRMP сервера"""
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.settimeout(2)
        ip_split = ip.split('.')
        packet = (
            b'SAMP' + 
            bytes([int(ip_split[0]), int(ip_split[1]), int(ip_split[2]), int(ip_split[3])]) + 
            port.to_bytes(2, byteorder='little') + 
            b'i'
        )
        sock.sendto(packet, (ip, port))
        data, _ = sock.recvfrom(2048)
        
        if data.startswith(b'SAMP') and data[10] == ord('i'):
            players = int.from_bytes(data[12:14], byteorder='little')
            max_players = int.from_bytes(data[14:16], byteorder='little')
            return f"{players} / {max_players}"
        return "Оффлайн ❌"
    except Exception:
        return "Недоступен ❌"
    finally:
        sock.close()

async def update_message_task(chat_id: int, message_id: int):
    """Фоновое автообновление"""
    while True:
        await asyncio.sleep(UPDATE_INTERVAL)
        online_text = get_crmp_online(SERVER_IP, SERVER_PORT)
        new_text = f"🎮 **Trinity Online | Status**\n\n👥 Текущий онлайн: `{online_text}`\n🔄 _Автообновление каждые {UPDATE_INTERVAL} сек._"
        
        try:
            await bot.edit_message_text(
                chat_id=chat_id, 
                message_id=message_id, 
                text=new_text,
                parse_mode="Markdown",
                reply_markup=get_keyboard() # Заново крепим кнопки при редактировании!
            )
        except TelegramBadRequest as e:
            if "message is not modified" not in str(e):
                break 

@dp.message(Command("online"))
async def cmd_online(message: Message):
    """Вызов меню с онлайном"""
    online_text = get_crmp_online(SERVER_IP, SERVER_PORT)
    text = f"🎮 **Trinity Online | Status**\n\n👥 Текущий онлайн: `{online_text}`\n🔄 _Автообновление каждые {UPDATE_INTERVAL} сек._"
    
    # Отправляем сообщение сразу с кнопками
    msg = await message.answer(text, parse_mode="Markdown", reply_markup=get_keyboard())
    
    # Запускаем цикл
    asyncio.create_task(update_message_task(message.chat.id, msg.message_id))

async def main():
    print("CRMP Бот запущен!")
    await dp.start_polling(bot)

if __name__ == "__main__":
    asyncio.run(main())
