const express = require('express');
const { requireAdmin } = require('../middleware/auth');
const controller = require('../controllers/apiKeyController');

const router = express.Router();

router.use(requireAdmin);
router.get('/', controller.listar);
router.put('/:provider', controller.salvar);
router.delete('/:provider', controller.remover);

module.exports = router;
