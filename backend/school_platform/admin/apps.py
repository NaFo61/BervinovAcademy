from django.contrib.admin.apps import AdminConfig


class AcademyAdminConfig(AdminConfig):
    default_site = "school_platform.admin.site.AcademyAdminSite"
