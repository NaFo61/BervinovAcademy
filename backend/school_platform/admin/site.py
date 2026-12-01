from urllib.parse import urlencode

from django.contrib.admin import AdminSite
from django.shortcuts import redirect
from django.urls import reverse


class AcademyAdminSite(AdminSite):
    site_title = "Bervinov Academy"
    site_header = "Bervinov Academy"
    index_title = "Обзор школы"
    enable_nav_sidebar = False

    def each_context(self, request):
        from school_platform.admin.dashboard import dashboard_nav

        context = super().each_context(request)
        if context["has_permission"]:
            context["dashboard_nav"] = dashboard_nav(request.user)
        return context

    def index(self, request, extra_context=None):
        from school_platform.admin.views import dashboard_callback

        if request.GET.get("view") == "finance":
            query = urlencode({"month": request.GET.get("period", "")})
            return redirect(f"{reverse('academy_admin_finance')}?{query}")
        response = super().index(request, extra_context)
        dashboard_callback(request, response.context_data)
        return response
