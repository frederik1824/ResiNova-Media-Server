const express = require('express');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const admin = require('firebase-admin');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// --- Configuración Firebase Admin ---
const serviceAccountPath = path.join(__dirname, 'serviceAccountKey.json');
if (fs.existsSync(serviceAccountPath)) {
    const serviceAccount = require(serviceAccountPath);
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
    });
    console.log("✅ Firebase Admin SDK inicializado.");
} else {
    console.warn("⚠️ Advertencia: No se encontró serviceAccountKey.json. Las funciones de administración de usuarios estarán deshabilitadas.");
}

// --- Endpoints de Administración de Usuarios ---

// Actualizar contraseña de un usuario
app.post('/admin/update-password', async (req, res) => {
    const { uid, newPassword } = req.body;
    
    if (!admin.apps.length) {
        return res.status(503).json({ error: 'Servicio de administración no configurado (falta serviceAccountKey.json)' });
    }

    try {
        await admin.auth().updateUser(uid, {
            password: newPassword
        });
        console.log(`Password updated for user: ${uid}`);
        res.json({ success: true, message: 'Contraseña actualizada correctamente' });
    } catch (error) {
        console.error('Error updating password:', error);
        res.status(500).json({ error: error.message });
    }
});

// Invitar usuario (Crear en Auth y opcionalmente enviar email)
app.post('/admin/invite-user', async (req, res) => {
    const { email, password, name } = req.body;

    if (!admin.apps.length) {
        return res.status(503).json({ error: 'Servicio de administración no configurado' });
    }

    try {
        // 1. Verificar si el usuario ya existe
        let userRecord;
        try {
            userRecord = await admin.auth().getUserByEmail(email);
            // Si ya existe, solo enviamos un reset password link (vía Firebase)
            const link = await admin.auth().generatePasswordResetLink(email);
            return res.json({ 
                success: true, 
                message: 'El usuario ya existe. Se ha generado un enlace de activación.',
                link 
            });
        } catch (e) {
            // Si no existe, lo creamos
            userRecord = await admin.auth().createUser({
                email,
                password: password || Math.random().toString(36).slice(-10), // Pass temporal si no se provee
                displayName: name
            });
            
            // Generar link de reset para que el usuario ponga su propia clave
            const link = await admin.auth().generatePasswordResetLink(email);
            
            console.log(`User invited: ${email}`);
            res.json({ 
                success: true, 
                message: 'Usuario creado e invitado correctamente',
                uid: userRecord.uid,
                activationLink: link
            });
        }
    } catch (error) {
        console.error('Error inviting user:', error);
        res.status(500).json({ error: error.message });
    }
});

// Directorio para guardar las fotos (Se crea si no existe)
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);

// Servir la carpeta de fotos de forma pública
app.use('/uploads', express.static(uploadDir));

// Configuración de almacenamiento con Multer
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, 'proof-' + uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({
    storage: storage,
    limits: { fileSize: 10 * 1024 * 1024 } // Límite aumentado a 10MB
});

app.post('/upload', upload.single('photo'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No se envió ninguna foto' });

    // Generamos la URL dinámica basada en la petición
    // Esto permite que funcione con localhost, IP o Dominio HTTPS automáticamente
    const protocol = req.headers['x-forwarded-proto'] || req.protocol;
    const host = req.get('host');
    const fileUrl = `${protocol}://${host}/uploads/${req.file.filename}`;
    
    res.json({ url: fileUrl });
});

app.listen(PORT, () => console.log(`🚀 Media Server listo en puerto ${PORT}`));
