const logger = require("custom-color-logs").print;
const path = require("path");
const Sequelize = require("sequelize");

const sequelize = new Sequelize({
  dialect: "sqlite",
  storage: path.join(__dirname, "data.db"),
  logging: false,
});

const News = sequelize.define("user", {
  id: {
    type: Sequelize.INTEGER,
    autoIncrement: true,
    primaryKey: true,
    allowNull: false,
  },
  title: {
    type: Sequelize.STRING,
    allowNull: false,
  },
  text: {
    type: Sequelize.TEXT,
    allowNull: false,
  },
  image: {
    type: Sequelize.TEXT,
    allowNull: true,
  },
  date: {
    type: Sequelize.STRING,
    allowNull: false,
  },
});

sequelize
  .sync({ alter: true })
  .then((result) => console.log(result))
  .catch((err) => console.log(err));

async function create(title, text, images = []) {
  const now = new Date();
  const formattedDate = `${now.getDate()}:${now.getMonth() + 1}:${now.getFullYear()}`;

  const imageValue =
    Array.isArray(images) && images.length > 0 ? JSON.stringify(images) : null;

  return await News.create({
    date: formattedDate,
    title: title,
    text: text,
    image: imageValue,
  });
}

async function getNews() {
  try {
    const rows = await News.findAll({ raw: true });
    return rows.map((row) => {
      if (!row.image) return { ...row, image: null };
      try {
        const parsed = JSON.parse(row.image);
        return { ...row, image: parsed };
      } catch {
        return row;
      }
    });
  } catch (err) {
    console.log(
      logger.DatabaseError("Ошибка при поиске новостей", err.message),
    );
    return [];
  }
}

module.exports = { create, getNews };
