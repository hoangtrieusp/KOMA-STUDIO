from fastapi import APIRouter

from app.modules.admin_ops.router import (
    router as admin_ops_router,
)
from app.modules.admin_ops.router import (
    webhook_router as marketplace_webhook_router,
)
from app.modules.ai_inference.router import router as ai_inference_router
from app.modules.analytics_bi.router import router as analytics_bi_router
from app.modules.auth.router import router as auth_router
from app.modules.catalog.router import router as catalog_router
from app.modules.inventory.router import router as inventory_router
from app.modules.orders.router import router as orders_router
from app.modules.payments.router import router as payments_router
from app.modules.pos.router import router as pos_router
from app.modules.reviews_cms.router import router as reviews_cms_router

api_v1_router = APIRouter(prefix="/api/v1")
api_v1_router.include_router(auth_router)
api_v1_router.include_router(catalog_router)
api_v1_router.include_router(inventory_router)
api_v1_router.include_router(orders_router)
api_v1_router.include_router(pos_router)
api_v1_router.include_router(payments_router)
api_v1_router.include_router(reviews_cms_router)
api_v1_router.include_router(ai_inference_router)
api_v1_router.include_router(analytics_bi_router)
api_v1_router.include_router(admin_ops_router)
api_v1_router.include_router(marketplace_webhook_router)
